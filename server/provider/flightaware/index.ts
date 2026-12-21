import type { Database } from 'bun:sqlite';
import { Temporal } from '@js-temporal/polyfill';
import { z } from 'zod';
import { airport } from '../../../shared/airports';
import type { Flight, Match, Report, Search } from '../../../shared/model';
import { budgetUnavailable, requestFailure } from '../errors';
import { flightNumber } from '../../../shared/flight-number';
import { statusUnits } from '../../../shared/status-checks';
import { matches, reportFor } from './flights';

interface Connection {
  key: string;
  limit: number;
  now(): number;
  send(url: string, init: RequestInit): Promise<Response>;
}

export type FlightAware = {
  stop?(): void;
  usage(): { enabled: boolean; used: number; limit: number };
  search(q: Search): Promise<Match[]>;
  refresh(flight: Flight): Promise<Report | undefined>;
};

const hour = 3_600_000;
const pagesPerMinute = 10;
const date = z.iso.date();
const code = z.string().trim().toUpperCase().regex(/^[A-Z0-9]{3,4}$/);
const query = z.union([
  z.strictObject({ date, number: z.string().max(16) }),
  z.strictObject({ date, from: code, to: code }),
]);
const envelope = z.looseObject({ links: z.object({ next: z.string().min(1).nullable() }).nullish() });

function bounds(day: string, origin?: string) {
  const zone = origin && airport(origin)?.tz;
  if (!zone) {
    // A number alone can depart anywhere from UTC+14 to UTC-12.
    const midnight = Date.parse(day);
    return { start: midnight - 14 * hour, end: midnight + 36 * hour };
  }
  const local = Temporal.PlainDate.from(day);
  return {
    start: local.toZonedDateTime(zone).epochMilliseconds,
    end: local.add({ days: 1 }).toZonedDateTime(zone).epochMilliseconds,
  };
}

function iso(ms: number) {
  return new Date(ms).toISOString().replace('.000Z', 'Z');
}

export function initFlightAwareRequests(db: Database) {
  db.exec(`CREATE TABLE IF NOT EXISTS flightaware_requests (
    account TEXT NOT NULL, at INTEGER NOT NULL, units INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS flightaware_usage ON flightaware_requests (account, at)`);
}

export function createFlightAware(db: Database, connection: Connection, account: string): FlightAware {
  const { key, limit } = connection;
  if (!Number.isSafeInteger(limit) || limit < 0)
    throw new Error('FlightAware monthly limit must be a nonnegative integer.');
  initFlightAwareRequests(db);
  const totals = db.query<{ used: number; calls: number }, [number, number, string]>(
    `SELECT coalesce(sum(units) FILTER (WHERE at >= ?), 0) AS used,
            count(*) FILTER (WHERE at > ?) AS calls FROM flightaware_requests WHERE account = ?`,
  );
  const prune = db.query('DELETE FROM flightaware_requests WHERE account = ? AND at < ?');
  const record = db.query('INSERT INTO flightaware_requests (account, at, units) VALUES (?, ?, ?)');
  let stopped = false;

  function spending() {
    const now = connection.now();
    const today = new Date(now);
    const month = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1);
    const minute = now - 60_000;
    return { ...totals.get(month, minute, account)!, now, before: Math.min(month, minute) };
  }

  function usage() {
    return { enabled: !!key, used: spending().used, limit };
  }

  // Reserve each page before dispatch. A failed response may still be billable.
  const charge = db.transaction((units: number) => {
    if (stopped) throw new Error('Flight source changed.');
    if (!key) throw new Error('Flight search is not configured. See Settings for setup.');
    const { used, calls, now, before } = spending();
    if (used + units > limit) throw new Error(budgetUnavailable(used, limit));
    if (calls >= pagesPerMinute) throw new Error('Rate limit reached. Try again in a minute.');
    prune.run(account, before);
    record.run(account, now, units);
  });

  async function page(url: URL, units: number) {
    charge.immediate(units);
    let response: Response;
    try {
      response = await connection.send(url.href, {
        method: 'GET',
        headers: { 'x-apikey': key, Accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new Error('Flight search is unreachable or timed out.');
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(requestFailure(response.status));
    }
    const data = envelope.safeParse(await response.json().catch(() => undefined));
    if (!data.success) throw new Error('Flight search returned unreadable data.');
    return data.data;
  }

  async function collect(path: string, scheduled: boolean) {
    const url = new URL(`https://aeroapi.flightaware.com/aeroapi${path}`);
    url.searchParams.set('max_pages', '1');
    const cursors = new Set<string>();
    let rows: unknown[] | undefined;
    for (; ;) {
      const data = await page(url, scheduled ? 4 : statusUnits.FlightAware);
      const batch = data[scheduled ? 'scheduled' : 'flights'];
      if (!Array.isArray(batch)) throw new Error('Search returned an invalid flight list.');
      if (rows) rows.push(...batch);
      else rows = batch;
      if (!data.links?.next) return rows;
      // Only carry the cursor forward, never a new path, page count or credential destination.
      const next = URL.parse(data.links.next, url);
      const cursor = next?.searchParams.get('cursor');
      if (next?.origin !== url.origin || !cursor || cursors.has(cursor))
        throw new Error('Search returned an invalid page link.');
      if (cursors.size + 1 >= pagesPerMinute)
        throw new Error('Search is too broad. Try a specific flight number.');
      cursors.add(cursor);
      url.searchParams.set('cursor', cursor);
    }
  }

  const pending = new Map<string, Promise<Match[]>>();
  function lookup(input: Search, path: string, scheduled: boolean, origin?: string) {
    // Clipped windows move with the clock, even for concurrent requests for the same service day.
    const target = 'number' in input ? `${input.number}/${origin ?? ''}` : `${input.from}/${input.to}`;
    const id = `${scheduled}/${input.date}/${target}`;
    const active = pending.get(id);
    if (active) return active;
    const result = collect(path, scheduled)
      .then((rows) => matches(rows, input, connection.now(), scheduled))
      .finally(() => pending.delete(id));
    pending.set(id, result);
    return result;
  }

  function schedules(input: Search, day: { start: number; end: number }) {
    const now = Temporal.Instant.fromEpochMilliseconds(connection.now()).toZonedDateTimeISO('UTC');
    const start = Math.max(day.start, now.subtract({ months: 3 }).epochMilliseconds);
    const end = Math.min(day.end, now.add({ years: 1 }).epochMilliseconds);
    if (start >= end) throw new Error('Schedules cover the past 3 months and the next year.');
    const path = `/schedules/${iso(start)}/${iso(end)}`;
    if ('number' in input) {
      // FlightAware accepts only an integer here. Match any suffix against the returned designator.
      const [, airline, digits] = /^([A-Z]{3}|.{2})(\d+)/.exec(input.number)!;
      return lookup(input, `${path}?airline=${airline}&flight_number=${digits}`, true);
    }
    return lookup(input, `${path}?origin=${input.from}&destination=${input.to}`, true);
  }

  async function byNumber(input: { date: string; number: string }, saved?: Flight) {
    const day = bounds(input.date, saved?.from);
    const now = connection.now();
    const start = Math.max(day.start, now - 10 * 24 * hour);
    const end = Math.min(day.end, now + 48 * hour);
    const departure = saved?.departure ?? saved?.scheduledTakeoff;
    if (departure) {
      const at = Date.parse(departure);
      if (at < start || at >= end) return [];
    }
    if (start < end) {
      const path = `/flights/${input.number}?ident_type=designator&start=${iso(start)}&end=${iso(end)}`;
      const items = await lookup(input, path, false, saved?.from);
      if (items.length || saved || (start === day.start && end === day.end)) return items;
    }
    return saved ? [] : schedules(input, day);
  }

  async function search(q: Search): Promise<Match[]> {
    const parsed = query.safeParse(q);
    if (!parsed.success)
      throw new Error('Enter a departure date and either a flight number or two airport codes.');
    const input = parsed.data;
    if ('number' in input) {
      const number = flightNumber(input.number);
      if (!number) throw new Error('Enter an IATA or ICAO flight number, such as KL1395.');
      return byNumber({ date: input.date, number });
    }
    if ((airport(input.from)?.code ?? input.from) === (airport(input.to)?.code ?? input.to))
      throw new Error('Choose different origin and destination airports.');
    return schedules(input, bounds(input.date, input.from));
  }

  async function refresh(flight: Flight): Promise<Report | undefined> {
    const number = flightNumber(flight.operatingNumber ?? '') ?? flightNumber(flight.number);
    if (!number || !date.safeParse(flight.date).success) return;
    return reportFor(await byNumber({ date: flight.date, number }, flight), flight);
  }

  return { usage, search, refresh, stop: () => { stopped = true; } };
}
