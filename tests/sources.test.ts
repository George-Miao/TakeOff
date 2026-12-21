import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { createRegional } from '../server/provider/regional';
import { createSources, initSources } from '../server/sources';
import { createStore } from '../server/store';
import type { CheckFrequency, Flight } from '../shared/model';

const secret = 'a test-only host encryption secret';
const query = { number: 'AA100', date: '2026-12-31' };
const departure = '2026-12-31T15:00:00Z';
const arrival = '2026-12-31T22:00:00Z';
const live = {
  ident_iata: query.number, origin: 'JFK', destination: 'LHR', scheduled_out: departure, scheduled_in: arrival,
};
const aero = {
  number: query.number,
  departure: { airport: { iata: 'JFK' }, scheduledTime: { utc: departure } },
  arrival: { airport: { iata: 'LHR' }, scheduledTime: { utc: arrival } },
};

function booking(fields: Partial<Flight> = {}): Flight {
  return {
    ...query, id: crypto.randomUUID(), outcome: 'planned', source: 'aerodatabox',
    from: 'JFK', to: 'LHR', departure, arrival, ...fields,
  };
}

function fixture(db: Database, env: Record<string, string> = {}) {
  const regional = createRegional(db, {});
  const sent: { url: URL; key: string | null }[] = [];
  const replies: unknown[] = [];
  let now = Date.parse('2026-12-30T12:00:00Z');
  const connection = {
    now: () => now,
    async sleep(ms: number) {
      now += ms;
    },
    async send(url: string, init: RequestInit) {
      const headers = new Headers(init.headers);
      sent.push({ url: new URL(url), key: headers.get('x-apikey') ?? headers.get('x-rapidapi-key') });
      const reply = replies.shift();
      const data = typeof reply === 'function' ? await reply(new URL(url)) : reply;
      if (data === undefined) throw new Error('Unexpected request');
      return data instanceof Response ? data : Response.json(data);
    },
  };
  function open(account: string, hostSecret: string | undefined = secret) {
    const store = createStore(db, account);
    const sources = createSources(db, store, regional, hostSecret, { connection, env });
    const events: string[] = [];
    async function stop() {
      const active = sources.current();
      events.push(`stop ${active.primary.usage().enabled ? active.name : 'None'}`);
      active.primary.stop?.();
    }
    function restart() {
      const active = sources.current();
      events.push(`start ${active.primary.usage().enabled ? active.name : 'None'}`);
    }
    const lifecycle = {
      stop, restart,
      setFrequency(value: CheckFrequency) { events.push(`frequency ${value}`); },
    };
    return {
      ...sources, store, events, lifecycle,
      save(input: unknown) { return sources.change(input, lifecycle); },
    };
  }
  return { sent, replies, open };
}

test('same-key accounts pay independently across replacement, provider switches, restore and disconnection', async () => {
  using db = new Database(':memory:');
  const { sent, replies, open } = fixture(db);
  const a = open('a');
  const b = open('b');
  const key = 'shared-test-credential';
  const fa = { provider: 'FlightAware', key, limit: 2 };
  await a.save(fa);
  await b.save(fa);
  expect(a.info().providers.FlightAware.limit).toBe(2);
  expect(db.serialize().includes(Buffer.from(key))).toBe(false);
  expect(JSON.stringify(a.info())).not.toContain(key);
  replies.push({ flights: [live] }, { flights: [] }, { flights: [] }, [aero], [aero]);
  await a.current().primary.search(query);
  expect(b.current().primary.usage().used).toBe(0);
  await b.current().primary.search(query);
  await a.save({ provider: 'FlightAware', key: 'replacement' });
  await a.current().primary.search(query);
  await expect(a.current().primary.search(query)).rejects.toThrow(/budget/);
  expect(b.current().primary.usage().used).toBe(1);
  await a.save({ provider: 'AeroDataBox', key, limit: 4 });
  await b.save({ provider: 'AeroDataBox', key });
  await a.current().primary.search(query);
  expect(b.info().providers.AeroDataBox.used).toBe(0);
  await b.current().primary.search(query);
  await a.save({ provider: 'None' });
  expect(a.current().primary.usage().enabled).toBe(false);
  await expect(a.current().primary.search(query)).rejects.toThrow(/not configured/);
  a.store.replace([booking()]);
  const restarted = open('a');
  expect(restarted.info().providers).toMatchObject({
    FlightAware: { used: 2, limit: 2 }, AeroDataBox: { used: 2, limit: 4 },
  });
  await restarted.save({ provider: 'FlightAware', key: 'another-key' });
  await expect(restarted.current().primary.search(query)).rejects.toThrow(/budget/);
  expect(sent.map(({ key }) => key)).toEqual([key, key, 'replacement', key, key]);
  expect(b.current().primary.usage()).toMatchObject({ enabled: true, used: 2, limit: 400 });
});

test('legacy import defers without encryption and never overrides personal choices or restores a removed key', async () => {
  using db = new Database(':memory:');
  initSources(db);
  db.run('INSERT INTO flightaware_requests VALUES (?, ?, ?)', ['owner', Date.parse('2026-12-10'), 18]);
  const env = { FLIGHTAWARE_KEY: 'old-flightaware', AERODATABOX_KEY: 'old-aero' };
  const { open, replies, sent } = fixture(db, env);
  const disconnected = open('owner', '');
  disconnected.importLegacy();
  expect(disconnected.info().writable).toBe(false);
  expect(disconnected.info().providers.FlightAware.used).toBe(18);
  await expect(disconnected.save({ provider: 'FlightAware', key: 'a-key' })).rejects.toThrow(/disabled/);
  await expect(disconnected.current().primary.search(query)).rejects.toThrow(/not configured/);
  const other = open('other');
  expect(other.current().primary.usage().enabled).toBe(false);
  expect(other.info().providers.FlightAware.used).toBe(0);
  const owner = open('owner');
  owner.importLegacy();
  expect(owner.current().name).toBe('FlightAware');
  expect(owner.current().primary.usage().used).toBe(18);
  expect(db.serialize().includes(Buffer.from(env.FLIGHTAWARE_KEY))).toBe(false);
  env.FLIGHTAWARE_KEY = 'changed-on-host';
  const again = open('owner');
  again.importLegacy();
  replies.push({ flights: [] }, []);
  await again.current().primary.search(query);
  await again.save({ provider: 'None' });
  const removed = open('owner');
  removed.importLegacy();
  expect(removed.current().primary.usage().enabled).toBe(false);
  expect(removed.info().providers.FlightAware.used).toBe(19);
  const choice = open('personal');
  await choice.save({ provider: 'AeroDataBox', key: 'my-key' });
  const after = open('personal');
  after.importLegacy();
  await after.current().primary.search(query);
  expect(sent.map(({ key }) => key)).toEqual(['old-flightaware', 'my-key']);
  const declined = open('declined', 'short');
  await declined.save({ provider: 'None' });
  const later = open('declined');
  later.importLegacy();
  expect(later.current().primary.usage().enabled).toBe(false);
});

test('credentials are bound to the account and provider and unavailable secrets do not destroy them', async () => {
  using db = new Database(':memory:');
  const { open, replies, sent } = fixture(db, { AERODATABOX_KEY: 'legacy-rapid-key' });
  const owner = open('owner');
  owner.importLegacy();
  expect(open('owner', 'another sufficiently long server secret').current().primary.usage().enabled).toBe(false);
  db.run(`INSERT INTO provider_sources (account, provider, encrypted)
    SELECT 'other', provider, encrypted FROM provider_sources WHERE account = 'owner'`);
  expect(open('other').current().primary.usage().enabled).toBe(false);
  db.run("UPDATE provider_sources SET provider = 'FlightAware' WHERE account = 'owner'");
  expect(open('owner').current().primary.usage().enabled).toBe(false);
  db.run("UPDATE provider_sources SET provider = 'AeroDataBox' WHERE account = 'owner'");
  replies.push([]);
  await open('owner').current().primary.search(query);
  expect(sent.map(({ key }) => key)).toEqual(['legacy-rapid-key']);
});

test('validation precedes shutdown; failed alert retirement resumes the old key and serialized changes use the latest limits', async () => {
  using db = new Database(':memory:');
  const { open, replies, sent } = fixture(db);
  const owner = open('owner');
  await owner.save({ provider: 'AeroDataBox', key: 'active' });
  for (const input of [
    { provider: 'FlightAware' }, { provider: 'FlightAware', key: 'key', limit: Number.MAX_SAFE_INTEGER + 1 },
    { provider: 'AeroDataBox', limit: -1 }, { provider: 'AeroDataBox', limit: 0.2 },
    { provider: 'None', key: 'key' }, { provider: 'AeroDataBox', key: 'bad\nkey' },
    { provider: 'None', account: 'other' }, { provider: 'AeroDataBox', checkFrequency: 'fast' },
  ]) await expect(owner.save(input)).rejects.toThrow();
  expect(owner.events).toEqual(['stop None', 'start AeroDataBox']);
  const old = owner.current();
  await expect(owner.change({ provider: 'FlightAware', key: 'new-key', checkFrequency: 'high' }, {
    ...owner.lifecycle,
    async stop() {
      old.primary.stop?.();
      throw new Error('Could not unsubscribe');
    },
  })).rejects.toThrow(/unsubscribe/);
  expect(owner.events).toEqual(['stop None', 'start AeroDataBox', 'start AeroDataBox']);
  await expect(old.primary.search(query)).rejects.toThrow(/source changed/);
  replies.push([]);
  await owner.current().primary.search(query);
  expect(sent[0].key).toBe('active');
  const retired = Promise.withResolvers<void>();
  const first = owner.change({ provider: 'FlightAware', key: 'new-key', limit: 4, checkFrequency: 'low' }, {
    ...owner.lifecycle, stop: () => retired.promise,
  });
  const second = owner.save({ provider: 'FlightAware', limit: 0 });
  retired.resolve();
  await Promise.all([first, second]);
  expect(owner.current().primary.usage()).toEqual({ enabled: true, used: 0, limit: 0 });
  await expect(owner.current().primary.search(query)).rejects.toThrow(/budget/);
  expect(owner.events.slice(-4)).toEqual(['frequency low', 'start FlightAware', 'stop FlightAware', 'start FlightAware']);
});

test('matching is explicit, pays once per service, moves only unique departures, and retries only remaining bookings', async () => {
  using db = new Database(':memory:');
  const { open, replies, sent } = fixture(db);
  const owner = open('owner');
  const other = open('other');
  const first = booking({ from: 'KJFK', number: 'AA 0100', departure: '2026-12-31T10:00:00-05:00',
    tripId: crypto.randomUUID(), seat: '3A', notes: 'Keep', departureGate: 'A7', sourceId: 'old-id' });
  const wrongRoute = booking({ to: 'CDG' });
  const wrongTime = booking({ departure: '2026-12-31T15:10:00Z' });
  const ambiguous = booking({ number: 'AA101' });
  const failed = booking({ number: 'AA102' });
  const incomplete = booking({ departure: undefined });
  const preserved = [
    booking({ source: 'manual' }), booking({ source: 'flighty' }), booking({ source: 'byair' }),
    booking({ outcome: 'flown' }), booking({ departure: '2026-12-30T10:00:00Z', date: '2026-12-30' }),
  ];
  const unchanged = [wrongRoute, wrongTime, ambiguous, failed, incomplete, ...preserved];
  owner.store.replace([first, ...unchanged]);
  other.store.replace([first]);
  await owner.save({ provider: 'AeroDataBox', key: 'prior' });
  expect(owner.info().providers.FlightAware.affected).toBe(6);
  await owner.save({ provider: 'FlightAware', key: 'new' });
  expect(sent).toEqual([]);
  expect(owner.store.flight(first.id)).toEqual(first);
  const alternate = { ...live, ident_iata: ambiguous.number };
  const lookup = (url: URL) => {
    if (url.pathname.endsWith('/AA102')) return new Response(null, { status: 503 });
    if (url.pathname.endsWith('/AA101'))
      return { flights: [{ ...alternate, fa_flight_id: 'one' }, { ...alternate, fa_flight_id: 'two' }] };
    return { flights: [live, { ...live, ident_iata: 'AA555' }] };
  };
  replies.push(lookup, lookup, lookup);
  const retry = { provider: 'FlightAware', match: true };
  expect(await owner.save(retry)).toEqual({ matched: 1, missing: 3, ambiguous: 1, failed: 1 });
  expect(owner.store.flight(first.id)).toEqual({ ...first, source: 'flightaware', sourceId: undefined });
  for (const flight of unchanged) expect(owner.store.flight(flight.id)).toEqual(flight);
  expect(other.store.flight(first.id)).toEqual(first);
  expect(owner.info().providers.FlightAware).toMatchObject({ used: 3, affected: 5 });
  const resolved = { flights: [alternate, { ...live, ident_iata: failed.number }] };
  replies.push(resolved, resolved, resolved);
  expect(await owner.save(retry)).toEqual({ matched: 2, missing: 3, ambiguous: 0, failed: 0 });
  expect(owner.info().providers.FlightAware).toMatchObject({ used: 6, affected: 3 });
  expect(owner.store.flight(failed.id)?.source).toBe('flightaware');
  expect(owner.store.flight(ambiguous.id)?.source).toBe('flightaware');
  replies.push({ flights: [] });
  await owner.save(retry);
  expect(sent.map(({ url }) => url.pathname.split('/').at(-1)).sort()).toEqual([
    'AA100', 'AA100', 'AA100', 'AA101', 'AA101', 'AA102', 'AA102',
  ]);
});

test('an exact schedule on an incomplete page cannot authorize a switch; retry keeps the four units already spent', async () => {
  using db = new Database(':memory:');
  const { open, replies, sent } = fixture(db);
  const owner = open('owner');
  const future = booking({ date: '2027-01-15', departure: '2027-01-15T15:00:00Z', arrival: '2027-01-15T22:00:00Z' });
  owner.store.replace([future]);
  const scheduled = [{ ...live, scheduled_out: future.departure, scheduled_in: future.arrival }];
  replies.push({ scheduled, links: { next: '?cursor=more' } }, { scheduled });
  const change = { provider: 'FlightAware', match: true };
  expect(await owner.save({ ...change, key: 'key', limit: 4 })).toMatchObject({ failed: 1 });
  expect(owner.store.flight(future.id)).toEqual(future);
  expect(owner.current().primary.usage().used).toBe(4);
  expect(await owner.save({ ...change, limit: 8 })).toMatchObject({ matched: 1 });
  expect(owner.store.flight(future.id)?.source).toBe('flightaware');
  expect(owner.current().primary.usage().used).toBe(8);
  expect(sent).toHaveLength(2);
});

test('switching to AeroDataBox respects budget, ambiguous arrivals, operator aliases and edits during a paid request', async () => {
  using db = new Database(':memory:');
  const { open, replies, sent } = fixture(db);
  const owner = open('owner');
  const flight = booking({ source: 'flightaware', number: 'BA1500', operatingNumber: 'AA 0100' });
  owner.store.replace([flight]);
  const change = { provider: 'AeroDataBox', match: true };
  expect(await owner.save({ ...change, key: 'key', limit: 1 })).toMatchObject({ failed: 1 });
  expect(sent).toEqual([]);
  replies.push([aero, { ...aero, arrival: { ...aero.arrival, scheduledTime: { utc: '2026-12-31T22:15Z' } } }]);
  expect(await owner.save({ ...change, limit: 6 })).toMatchObject({ ambiguous: 1 });
  expect(owner.store.flight(flight.id)).toEqual(flight);
  const pending = Promise.withResolvers<unknown>();
  const dispatched = Promise.withResolvers<void>();
  replies.push(() => {
    dispatched.resolve();
    return pending.promise;
  });
  const matching = owner.save(change);
  await dispatched.promise;
  const edited = { ...flight, notes: 'new details' };
  owner.store.save([{ id: flight.id, base: flight, mine: edited }]);
  pending.resolve([aero]);
  expect(await matching).toMatchObject({ failed: 1 });
  expect(owner.store.flight(flight.id)).toEqual(edited);
  replies.push([aero]);
  expect(await owner.save(change)).toMatchObject({ matched: 1 });
  expect(owner.store.flight(flight.id)).toEqual({ ...edited, source: 'aerodatabox' });
  expect(owner.info().providers.AeroDataBox.used).toBe(6);
  expect(sent.map(({ url }) => url.pathname)).toEqual(Array(3).fill('/flights/number/AA100/2026-12-31'));
});
