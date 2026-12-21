import type { Database } from 'bun:sqlite';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { airport, localParts } from '../shared/airports';
import { flightNumber } from '../shared/flight-number';
import type { SourceResult, Sources } from '../shared/http';
import { checkFrequency, type CheckFrequency, type Flight, type Match, type Provider } from '../shared/model';
import { monthlyUnits } from '../shared/status-checks';
import { sameFlight } from '../shared/sync';
import type { Providers } from './provider';
import { createAero } from './provider/aerodatabox';
import { initAeroRequests, type Connection } from './provider/aerodatabox/rapid';
import { createFlightAware, initFlightAwareRequests } from './provider/flightaware';
import type { Regional } from './provider/regional';
import type { Store } from './store';

const credential = z.string().trim().max(512).regex(/^[!-~]+$/);
const changeSchema = z.union([
  z.strictObject({ provider: z.literal('None'), match: z.literal(false).optional() }),
  z.strictObject({
    provider: z.enum(['FlightAware', 'AeroDataBox']),
    key: credential.optional(),
    limit: z.int().nonnegative().optional(),
    checkFrequency: checkFrequency.optional(),
    match: z.boolean().optional(),
  }),
]);

interface SourceLifecycle {
  stop(): Promise<void>;
  restart(): void;
  setFrequency(value: CheckFrequency): void;
}

interface Saved {
  provider: Provider | null;
  encrypted: Uint8Array | null;
  flightaware: number | null;
  aerodatabox: number | null;
}

export function initSources(db: Database) {
  initAeroRequests(db);
  initFlightAwareRequests(db);
  // A row with a null provider records an explicit removal. Never re-import over that decision.
  db.run(`CREATE TABLE IF NOT EXISTS provider_sources (
    account TEXT NOT NULL PRIMARY KEY, provider TEXT, encrypted BLOB, flightaware INTEGER, aerodatabox INTEGER
  )`);
}

function encrypt(key: string, secret: Uint8Array, account: string, provider: Provider) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', secret, nonce);
  cipher.setAAD(Buffer.from(JSON.stringify([account, provider])));
  const data = cipher.update(key, 'utf8');
  const end = cipher.final();
  return Buffer.concat([nonce, cipher.getAuthTag(), data, end]);
}

function decrypt(saved: Saved, secret: Uint8Array, account: string) {
  const { encrypted, provider } = saved;
  if (!encrypted || !provider) return;
  try {
    const cipher = createDecipheriv('aes-256-gcm', secret, encrypted.subarray(0, 12));
    cipher.setAAD(Buffer.from(JSON.stringify([account, provider])));
    cipher.setAuthTag(encrypted.subarray(12, 28));
    return cipher.update(encrypted.subarray(28), undefined, 'utf8') + cipher.final('utf8');
  } catch {
    // A changed host secret must not block the logbook or destroy the saved credential.
    return;
  }
}

// The opposite paid provider is the only incompatible source. Missing departure times
// still count for the switch summary, but cannot justify a paid matching request.
function affected(flight: Flight, now: number): Provider | undefined {
  if (flight.source !== 'flightaware' && flight.source !== 'aerodatabox') return;
  if (flight.outcome !== 'planned' || flight.actualDeparture || flight.takeoff || flight.actualArrival || flight.landing)
    return;
  const start = flight.departure ?? flight.scheduledTakeoff;
  if (start ? Date.parse(start) <= now : flight.date < localParts(new Date(now).toISOString(), flight.from).date)
    return;
  return flight.source === 'flightaware' ? 'AeroDataBox' : 'FlightAware';
}

function code(value: string) {
  return airport(value)?.code ?? value;
}

function exact(base: Flight, number: string, items: Match[]) {
  const from = code(base.from);
  const to = code(base.to);
  const departure = Date.parse(base.departure!);
  return items.filter(({ flight }) =>
    flight.date === base.date && flight.number === number &&
    (!base.operatingNumber || !flight.operatingNumber || flight.operatingNumber === number) &&
    code(flight.from) === from && code(flight.to) === to &&
    flight.departure && Date.parse(flight.departure) === departure,
  );
}

async function matchUpcoming(store: Store, providers: Providers, now: () => number, result: SourceResult) {
  // One number search can cover multiple bookings or legs on the same service day.
  const groups = new Map<string, { number: string; date: string; bookings: Flight[] }>();
  const start = now();
  for (const flight of store.flights()) {
    if (affected(flight, start) !== providers.name) continue;
    const number = flightNumber(flight.operatingNumber?.trim() || flight.number);
    if (!number || !flight.departure) {
      result.missing++;
      continue;
    }
    const id = `${number}/${flight.date}`;
    const group = groups.get(id);
    if (group) group.bookings.push(flight);
    else groups.set(id, { number, date: flight.date, bookings: [flight] });
  }
  const unchanged = (base: Flight) => sameFlight(base, store.flight(base.id)) && affected(base, now()) === providers.name;
  for (const { number, date, bookings } of groups.values()) {
    if (!bookings.some(unchanged)) {
      result.failed += bookings.length;
      continue;
    }
    let items: Match[];
    try {
      items = await providers.primary.search({ number, date });
    } catch {
      result.failed += bookings.length;
      continue;
    }
    for (const base of bookings) {
      if (!unchanged(base)) {
        result.failed++;
        continue;
      }
      const candidates = exact(base, number, items);
      if (!candidates.length) result.missing++;
      else if (candidates.length > 1) result.ambiguous++;
      else {
        // No schedule or observations from the lookup replace the traveler's details.
        const { source, sourceId } = candidates[0].flight;
        const mine = { ...base, source, sourceId };
        store.save([{ id: base.id, base, mine }]);
        result.matched++;
      }
    }
  }
}

interface Options {
  connection?: Pick<Connection, 'now' | 'send' | 'sleep'>;
  env?: Record<string, string | undefined>;
}

export function createSources(db: Database, store: Store, regional: Regional, secret?: string, options: Options = {}) {
  initSources(db);
  const { account } = store;
  const env = options.env ?? process.env;
  const connection = options.connection ?? { now: Date.now, sleep: Bun.sleep, send: fetch };
  const encryption = secret && secret.trim().length >= 32 ? createHash('sha256').update(secret).digest() : undefined;
  const read = db.query<Saved, [string]>('SELECT * FROM provider_sources WHERE account = ?');
  const write = db.query(`INSERT OR REPLACE INTO provider_sources
    (account, provider, encrypted, flightaware, aerodatabox) VALUES (?, ?, ?, ?, ?)`);
  const usage = db.query<Record<Provider, number>, [string, number]>(`SELECT
    (SELECT coalesce(sum(units), 0) FROM flightaware_requests WHERE account = ?1 AND at >= ?2) AS FlightAware,
    (SELECT coalesce(sum(units), 0) FROM aero_requests WHERE account = ?1 AND at >= ?2) AS AeroDataBox`);
  let saved = read.get(account);
  let active: Providers | undefined;

  function limit(provider: Provider) {
    const value = provider === 'FlightAware' ? saved?.flightaware : saved?.aerodatabox;
    return value ?? monthlyUnits[provider];
  }

  function current(): Providers {
    if (active) return active;
    const key = saved && encryption ? decrypt(saved, encryption, account) : undefined;
    if (key && saved?.provider === 'FlightAware') {
      const primary = createFlightAware(db, { ...connection, key, limit: limit('FlightAware') }, account);
      return active = { name: 'FlightAware', primary };
    }
    const primary = createAero(db, { ...connection, key, limit: limit('AeroDataBox') }, account);
    return active = { name: 'AeroDataBox', primary, regional };
  }

  function info(flights = store.flights()): Sources {
    const now = connection.now();
    const today = new Date(now);
    const used = usage.get(account, Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1))!;
    const providers = {
      FlightAware: { limit: limit('FlightAware'), used: used.FlightAware, affected: 0 },
      AeroDataBox: { limit: limit('AeroDataBox'), used: used.AeroDataBox, affected: 0 },
    };
    for (const flight of flights) {
      const provider = affected(flight, now);
      if (provider) providers[provider].affected++;
    }
    return { writable: !!encryption, providers };
  }

  function importLegacy() {
    if (!encryption || saved) return;
    const provider = env.FLIGHTAWARE_KEY?.trim() ? 'FlightAware' : 'AeroDataBox';
    const key = credential.safeParse(provider === 'FlightAware' ? env.FLIGHTAWARE_KEY : env.AERODATABOX_KEY);
    if (!key.success) return;
    db.run('INSERT OR IGNORE INTO provider_sources (account, provider, encrypted) VALUES (?, ?, ?)',
      [account, provider, encrypt(key.data, encryption, account, provider)]);
    saved = read.get(account);
    active = undefined;
  }

  const commit = db.transaction((next: Saved, frequency: CheckFrequency | undefined, lifecycle: SourceLifecycle) => {
    write.run(account, next.provider, next.encrypted, next.flightaware, next.aerodatabox);
    if (frequency) lifecycle.setFrequency(frequency);
  });

  async function apply(input: unknown, lifecycle: SourceLifecycle) {
    const parsed = changeSchema.safeParse(input);
    if (!parsed.success) throw new Error('Invalid flight source settings.');
    const change = parsed.data;
    const frequency = change.provider === 'None' ? undefined : change.checkFrequency;
    const next: Saved = {
      provider: null, encrypted: null,
      flightaware: saved?.flightaware ?? null, aerodatabox: saved?.aerodatabox ?? null,
    };
    if (change.provider !== 'None') {
      const { provider, key } = change;
      if (!encryption) throw new Error('Saving flight data keys is disabled on this server.');
      if (!key && (saved?.provider !== provider || !current().primary.usage().enabled))
        throw new Error(`Enter a ${provider} key.`);
      next.provider = provider;
      next.encrypted = key ? encrypt(key, encryption, account, provider) : saved!.encrypted;
      if (change.limit !== undefined) {
        if (provider === 'FlightAware') next.flightaware = change.limit;
        else next.aerodatabox = change.limit;
      }
    }
    if (!saved || next.encrypted !== saved.encrypted || next.flightaware !== saved.flightaware ||
        next.aerodatabox !== saved.aerodatabox) {
      try {
        await lifecycle.stop();
        commit(next, frequency, lifecycle);
        saved = next;
      } finally {
        // A failed remote unsubscribe leaves the previous choice intact, but its adapter is stopped.
        active?.primary.stop?.();
        active = undefined;
        lifecycle.restart();
      }
    } else if (frequency) {
      lifecycle.setFrequency(frequency);
    }
    const result: SourceResult = { matched: 0, missing: 0, ambiguous: 0, failed: 0 };
    if (change.match) await matchUpcoming(store, current(), connection.now, result);
    return result;
  }

  let turn = Promise.resolve();
  async function change(input: unknown, lifecycle: SourceLifecycle) {
    const previous = turn;
    const { promise, resolve } = Promise.withResolvers<void>();
    turn = promise;
    await previous;
    try {
      return await apply(input, lifecycle);
    } finally {
      resolve();
    }
  }

  return { current, info, importLegacy, change };
}
