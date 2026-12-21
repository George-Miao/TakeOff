import { Database } from 'bun:sqlite';
import { expect, spyOn, test } from 'bun:test';
import webpush from 'web-push';
import { createAero } from '../server/provider/aerodatabox';
import { createFlightAware } from '../server/provider/flightaware';
import { localParts } from '../shared/airports';
import { createMonitor } from '../server/monitor';
import { changes, type Seen } from '../server/monitor/changes';
import { matchingReport } from '../server/provider/aerodatabox/flights';
import { createHooks } from '../server/provider/aerodatabox/hooks';
import { createObservations } from '../server/monitor/observations';
import { outcome, rank, timing } from '../server/monitor/plan';
import { createPush } from '../server/monitor/push';
import { profile } from '../server/profile';
import { createStore, type Store } from '../server/store';
import { publishable, resolve } from '../shared/live';
import { checkFrequency, defaults, type Flight, type Report, type Settings } from '../shared/model';
import { estimatedRequests } from '../shared/status-checks';

const minute = 60_000;
const hour = 60 * minute;
const now = Date.now();
const iso = (ms: number) => new Date(ms).toISOString();
const flight: Flight = {
  id: crypto.randomUUID(),
  source: 'manual',
  outcome: 'planned',
  date: iso(now).slice(0, 10),
  number: 'BR 0007',
  from: 'TPE',
  to: 'LHR',
  departure: iso(now),
  arrival: iso(now + 12 * hour),
};
const report: Report = { source: 'AeroDataBox', at: iso(now), fetched: iso(now), validUntil: iso(now + hour) };

test('local movements take priority while valid, airport conditions and positions are not leg status', () => {
  const primary: Report = { ...report, status: 'scheduled', gate: 'A1', arrivalTerminal: '3', belt: '1' };
  const airport: Report = {
    ...report,
    source: 'TPE',
    gate: 'B2',
    terminal: '2',
    belt: '7',
    at: iso(now - minute),
    validUntil: iso(now + minute),
  };
  const disruption: Report = { ...report, source: 'FAA', context: 'Airport delays', status: 'delayed' };
  expect(resolve([primary, airport, disruption], now)).toMatchObject({
    gate: 'B2',
    terminal: '2',
    arrivalTerminal: '3',
    belt: '7',
    status: 'scheduled',
    context: 'Airport delays',
  });
  expect(resolve([airport, primary], now + minute)?.gate).toBe('A1');
  const location: Report = { ...report, position: [51.4, -0.46, now] };
  expect(resolve([location, disruption], now)?.status).toBeUndefined();
  expect(resolve([location], now + 20 * minute)?.position).toBeUndefined();
  expect(resolve([primary, { ...airport, status: 'canceled' }], now)?.status).toBe('uncertain');
  expect(
    resolve(
      [
        { ...primary, status: 'departed' },
        { ...airport, status: 'arrived' },
      ],
      now,
    )?.status,
  ).toBe('arrived');
});

test('only short-lived public status and estimates reach visitors, never owner fields from another source', () => {
  const older = { ...report, at: iso(now - hour), arrival: flight.arrival, gate: 'A7' };
  const privateData: Report[] = [
    { ...report, source: 'VariFlight', departure: flight.departure, status: 'delayed' },
    { ...report, source: 'ODPT', status: 'canceled', terminal: '2' },
    { ...report, source: 'Avinor', status: 'canceled', arrival: flight.arrival },
  ];
  expect(resolve([older], now)?.arrival).toBe(flight.arrival);
  expect(publishable([older, ...privateData], now)).toBeUndefined();
  const fresh: Report = {
    ...report,
    status: 'boarding',
    registration: 'PRIVATE',
    gate: '77',
    position: [1, 2, now],
  };
  const open = publishable([fresh, ...privateData], now);
  expect(open).toEqual({
    source: report.source,
    at: report.at,
    fetched: report.fetched,
    validUntil: iso(now + 30 * minute),
    status: 'boarding',
  });
  expect(publishable([fresh], now + 30 * minute)).toBeUndefined();
});

test('alert threshold, missing fields and muted changes do not cause repeat pushes', () => {
  const seen: Seen = {};
  const prefs = { ...defaults, delayMinutes: 25 };
  const delayed = { ...report, departure: iso(now + 25 * minute) };
  expect(
    changes(seen, flight, { ...report, departure: iso(now + 24 * minute), terminal: '1' }, prefs),
  ).toEqual({ owner: false, trip: true });
  expect(changes(seen, flight, delayed, prefs)).toEqual({ owner: true, trip: false });
  expect(changes(seen, flight, { ...delayed, departure: iso(now + 26 * minute) }, prefs)).toEqual({ owner: false, trip: false });
  expect(changes(seen, flight, { ...report, terminal: '2' }, prefs)).toEqual({ owner: true, trip: true });
  expect(changes(seen, { ...flight, muted: true }, { ...report, gate: 'B2' }, prefs)).toEqual({ owner: false, trip: true });
  changes(seen, flight, report, prefs);
  expect(changes(seen, flight, { ...report, gate: 'B2' }, prefs)).toEqual({ owner: false, trip: false });
  expect(changes(seen, flight, { ...report, gate: 'C3' }, prefs)).toEqual({ owner: true, trip: true });
  expect(changes(seen, flight, { ...report, belt: '5' }, { ...prefs, events: ['baggage'] })).toEqual({ owner: true, trip: false });
  expect(changes(seen, flight, { ...report, status: 'arrived' }, prefs)).toEqual({ owner: false, trip: true });
  expect(changes(seen, flight, { ...report, status: 'arrived' }, prefs)).toEqual({ owner: false, trip: false });
});

test('monitoring windows include the 72-hour boundary and recover past webhook coverage through arrival', () => {
  expect(timing(flight, undefined, now - 72 * hour - 1).started).toBeFalse();
  expect(timing(flight, undefined, now - 72 * hour).webhook).toBeTrue();
  const late = now + 6 * hour;
  const window = timing(flight, undefined, late);
  expect(window.webhook).toBeFalse();
  expect(rank(window, now, late, 'AeroDataBox')).toBeGreaterThan(0);
  expect(rank(window, late, late + 5 * minute, 'AeroDataBox')).toBe(0);
  expect(rank(window, now + 11 * hour, now + 12 * hour, 'AeroDataBox')).toBeGreaterThan(0);
  expect(timing(flight, undefined, now + 19 * hour).overdue).toBeTrue();
  expect(outcome({ ...report, status: 'landed', landing: iso(now) }, now)).toBeUndefined();
  expect(outcome({ ...report, status: 'arrived' }, now)).toBe('flown');
  expect(outcome({ ...report, status: 'canceled' }, now)).toBe('canceled');
  for (const status of ['uncertain', 'diverted'] as const)
    expect(outcome({ ...report, status }, now)).toBe('review');
});

test('FlightAware Mid checks every 4 hours until the final day, then every 90 minutes until 3 hours out', () => {
  const checks: number[] = [];
  let last = 0;
  for (let before = 48 * 60; before >= 3 * 60; before--) {
    const at = now - before * minute;
    if (rank(timing(flight, undefined, at), last, at, 'FlightAware', 'mid')) {
      checks.push(before);
      last = at;
    }
  }
  expect(checks).toEqual([
    ...Array.from({ length: 6 }, (_, i) => (48 - 4 * i) * 60 - 1),
    ...Array.from({ length: 14 }, (_, i) => 24 * 60 - 90 * i),
    3 * 60,
  ]);
});

test('estimates match the actual checks through arrival for each provider and frequency', () => {
  for (const mode of ['FlightAware', 'AeroDataBox', 'webhook'] as const) {
    const durations = mode === 'FlightAware' ? [30, 70, 180, 720] : [70, 180, 720];
    for (const duration of durations) {
      const leg = { ...flight, arrival: iso(now + duration * minute) };
      const totals = checkFrequency.options.map((frequency) => {
        let last = 0;
        let count = 0;
        for (let offset = -(mode === 'FlightAware' ? 48 : 72) * 60; offset <= duration; offset++) {
          const at = now + offset * minute;
          if (rank(timing(leg, undefined, at), last, at, mode, frequency)) {
            count++;
            last = at;
          }
        }
        expect(last).toBe(Date.parse(leg.arrival));
        expect(estimatedRequests(frequency, duration, mode)).toBe(count);
        return count;
      });
      if (mode === 'FlightAware') {
        // A 30-minute hop has fewer available polling minutes than High requests.
        if (duration === 30) expect(totals).toEqual([50, 100, 171]);
        else expect(totals.map((checks) => 1000 / checks)).toEqual([20, 10, 5]);
      } else {
        expect(totals[0]).toBeLessThan(totals[1]);
        expect(totals[1]).toBeLessThan(totals[2]);
      }
    }
  }
});

test('a flight override wins over changing defaults without resetting its last check', async () => {
  using db = new Database(':memory:', { strict: true });
  const store = createStore(db, 'test');
  const departure = iso(now + 36 * hour);
  const leg = { ...flight, departure, arrival: iso(now + 39 * hour), date: localParts(departure, flight.from).date };
  store.replace([leg, { ...leg, id: crypto.randomUUID(), number: 'BR8', checkFrequency: 'high' }]);
  const calls: string[] = [];
  const primary = createFlightAware(db, {
    key: 'local-test', limit: 100, now: Date.now,
    async send(url) {
      calls.push(new URL(url).pathname.split('/').at(-1)!);
      return Response.json({ flights: [] });
    },
  }, store.account);
  const preferences: Settings = { ...defaults, checkFrequency: 'low' };
  const monitor = createMonitor(db, store, { name: 'FlightAware', primary }, () => preferences);
  await monitor.tick();
  expect(calls).toEqual(['BR8']);
  preferences.checkFrequency = 'mid';
  await monitor.tick();
  expect(calls).toEqual(['BR8', 'BR7']);
});

test('an alert for a different day, route, departure or flight number cannot update the selected leg', () => {
  for (const change of [
    { date: '2001-03-15' },
    { to: 'CDG' },
    { from: 'HKG' },
    { departure: iso(now + hour) },
    { number: 'BR8' },
  ]) {
    expect(matchingReport(flight, 'BR7', [{ flight: { ...flight, ...change }, report }])).toBeUndefined();
  }
  expect(matchingReport(flight, 'BR7', [{ flight, report }])).toBe(report);
});

test('number subscriptions survive restart, authenticate the matching callback and preserve a recovery reserve', async () => {
  using db = new Database(':memory:', { strict: true });
  const remote = crypto.randomUUID();
  const host = 'https://example.invalid';
  const methods: string[] = [];
  let callback = '';
  let time = now;
  const aero = createAero(db, {
    key: 'offline',
    limit: 10,
    now: () => time,
    sleep: async (ms) => {
      time += ms;
    },
    async send(url, init) {
      const path = new URL(url).pathname;
      methods.push(`${init.method} ${path}`);
      if (path === '/subscriptions/balance') return Response.json({ creditsRemaining: 0 });
      if (path.endsWith('/refill')) return Response.json({ creditsRemaining: 2 });
      if (init.method === 'DELETE') return new Response(null, { status: 204 });
      callback = JSON.parse(String(init.body)).url;
      return Response.json({ id: remote });
    },
  }, 'test');
  const wanted = new Set(['BR7']);
  const hooks = createHooks(db, aero, 'test', host);
  await hooks.reconcile(wanted, 8, now);
  expect(aero.usage().used).toBe(2);
  const secret = callback.slice(`${host}/api/webhook/`.length);
  const body = { subscription: { id: remote, subject: { type: 'FlightByNumber', id: 'BR 007' } } };
  expect(hooks.authenticate(secret, body)).toBe('BR7');
  const wrong = `${secret[0] === 'A' ? 'B' : 'A'}${secret.slice(1)}`;
  expect(hooks.authenticate(wrong, body)).toBeUndefined();
  expect(
    hooks.authenticate(secret, { subscription: { ...body.subscription, id: crypto.randomUUID() } }),
  ).toBeUndefined();
  const resumed = createHooks(db, aero, 'test', host);
  await resumed.reconcile(wanted, 8, now + minute);
  expect(methods.filter((m) => m.startsWith('POST /subscriptions/webhook'))).toHaveLength(1);
  await resumed.reconcile(new Set(), 0, now + 2 * minute);
  expect(methods).toContain(`DELETE /subscriptions/webhook/${remote}`);
  expect(resumed.authenticate(secret, body)).toBeUndefined();
});

function alertMonitor(
  db: Database,
  store: Store,
  send: (url: string, init: RequestInit) => Promise<Response>,
) {
  let time = now;
  const primary = createAero(db, {
    key: 'shared-key',
    limit: 400,
    now: () => time,
    sleep: async (ms) => { time += ms; },
    send,
  }, store.account);
  const regional = {
    usage: () => ({ china: false, chinaCalls: 0, japan: false }),
    refresh: async () => [],
  };
  const original = process.env.PUBLIC_URL;
  try {
    process.env.PUBLIC_URL = 'https://example.invalid';
    return createMonitor(db, store, { name: 'AeroDataBox', primary, regional }, () => defaults);
  } finally {
    if (original === undefined) delete process.env.PUBLIC_URL;
    else process.env.PUBLIC_URL = original;
  }
}

test('identical legs and number alerts stay with their account across delivery, restart and a provider change', async () => {
  using db = new Database(':memory:', { strict: true });
  const leg = { ...flight, date: localParts(iso(now), flight.from).date };
  const retired: string[] = [];
  const remote = crypto.randomUUID();
  async function traveler(account: string) {
    const store = createStore(db, account);
    store.replace([leg]);
    let secret = '';
    const monitor = alertMonitor(db, store, async (url, init) => {
      if (init.method === 'DELETE') {
        retired.push(account);
        return new Response(null, { status: 204 });
      }
      if (init.method === 'POST') {
        secret = new URL(JSON.parse(String(init.body)).url).pathname.split('/').at(-1)!;
        return Response.json({ id: remote });
      }
      if (url.endsWith('/balance')) return Response.json({ creditsRemaining: 10 });
      return Response.json([]);
    });
    await monitor.tick();
    return { store, monitor, secret };
  }
  const a = await traveler('a');
  const b = await traveler('b');
  const event = (gate: string) => ({
    id: crypto.randomUUID(),
    timestampUtc: iso(now),
    deliveryAttempt: { seqNo: 1, costCredits: 1, timestampUtc: iso(now) },
    subscription: { id: remote, subject: { type: 'FlightByNumber', id: 'BR7' } },
    flights: [{
      number: 'BR7', status: 'Boarding', lastUpdatedUtc: iso(now),
      departure: { airport: { iata: flight.from }, scheduledTime: { utc: flight.departure }, gate },
      arrival: { airport: { iata: flight.to } },
    }],
  });
  expect(await b.monitor.webhook(a.secret, event('A1'))).toBeFalse();
  expect(await a.monitor.webhook(a.secret, event('A1'))).toBeTrue();
  expect(b.monitor.reports()).toEqual({});
  expect(await b.monitor.webhook(b.secret, event('B2'))).toBeTrue();
  const restored = (store: Store) => createObservations(db, store, () => defaults, 'AeroDataBox').reports();
  expect(restored(a.store)[flight.id][0].gate).toBe('A1');
  expect(restored(b.store)[flight.id][0].gate).toBe('B2');

  await a.monitor.stop();
  expect(retired).toEqual(['a']);
  expect(restored(a.store)).toEqual({});
  expect(restored(b.store)[flight.id][0].gate).toBe('B2');
  expect(await a.monitor.webhook(a.secret, event('A2'))).toBeFalse();
  expect(await b.monitor.webhook(b.secret, event('B3'))).toBeTrue();
});

test('a source change drains a pending alert creation and retries failed retirement with the old key', async () => {
  using db = new Database(':memory:', { strict: true });
  const store = createStore(db, 'test');
  store.replace([flight, { ...flight, id: crypto.randomUUID(), number: 'BR8' }]);
  const remote = crypto.randomUUID();
  const started = Promise.withResolvers<void>();
  const response = Promise.withResolvers<Response>();
  const requests: string[] = [];
  let fail = true;
  async function send(url: string, init: RequestInit) {
    requests.push(`${init.method} ${new URL(url).pathname}`);
    if (init.method === 'POST') {
      started.resolve();
      return response.promise;
    }
    return new Response(null, { status: fail ? 503 : 204 });
  }
  const monitor = alertMonitor(db, store, send);
  const tick = monitor.tick();
  await started.promise;
  const stopped = monitor.stop();
  response.resolve(Response.json({ id: remote }));
  await expect(stopped).rejects.toThrow();
  await tick;
  await monitor.tick();
  await expect(monitor.search({ number: 'BR7', date: flight.date })).rejects.toThrow();
  await expect(monitor.refresh(flight)).rejects.toThrow();
  const deletion = `DELETE /subscriptions/webhook/${remote}`;
  expect(requests).toEqual([expect.stringContaining('POST /subscriptions/webhook/'), deletion]);
  fail = false;
  await alertMonitor(db, store, send).stop();
  expect(requests.slice(1)).toEqual([deletion, deletion]);
});

test('online-only reports disappear on restart, permitted alerts stay deduplicated, and stale requests cannot undo a correction', () => {
  using db = new Database(':memory:', { strict: true });
  const store = createStore(db, 'test');
  store.replace([flight]);
  const state = createObservations(db, store, () => defaults, 'AeroDataBox');
  const watch = state.watch(flight);
  const saved = { ...report, gate: 'A1' };
  state.apply(
    watch,
    [saved, { ...report, source: 'VariFlight', belt: '3' }, { ...report, source: 'ODPT', status: 'arrived' }],
    true,
    true,
    now,
  );
  expect(store.flight(flight.id)?.outcome).toBe('planned');
  expect(state.reports()[flight.id]).toHaveLength(3);
  const restored = createObservations(db, store, () => defaults, 'AeroDataBox');
  expect(restored.reports()[flight.id]).toEqual([saved]);
  const next = restored.watch(flight);
  expect(restored.apply(next, [{ ...saved, fetched: iso(now + 1) }], false, false, now + 1)).toBeUndefined();
  store.setOutcome(flight.id, 'skipped');
  restored.apply(next, [{ ...report, status: 'arrived', at: iso(now + 2) }], false, true, now + 2);
  expect(store.flight(flight.id)?.outcome).toBe('skipped');
  store.replace([]);
  expect(restored.reports()).toEqual({});
});

test('a FlightAware arrival counts a byAir booking automatically without publishing the live report', () => {
  using db = new Database(':memory:', { strict: true });
  const store = createStore(db, 'test');
  const booking: Flight = {
    ...flight,
    source: 'byair',
    date: localParts(iso(now - 12 * hour), flight.from).date,
    departure: iso(now - 12 * hour),
    arrival: iso(now),
  };
  store.replace([booking]);
  const settings = { ...defaults, showStats: true };
  const state = createObservations(db, store, () => settings, 'FlightAware');
  const shared = () => profile('Owner', settings, store.flights(), state.reports(), now)!.years!.all;
  const arrived: Report = { ...report, source: 'FlightAware', status: 'arrived', actualArrival: iso(now) };
  expect(shared().flights).toBe(0);
  state.apply(state.watch(booking), [arrived], false, true, now);

  expect(store.flight(booking.id)?.outcome).toBe('flown');
  expect(store.flight(booking.id)?.actualArrival).toBeUndefined();
  expect(shared()).toMatchObject({ flights: 1, routes: [{ from: 'LHR', to: 'TPE', count: 1 }] });
  expect(publishable(state.reports()[booking.id], now)).toBeUndefined();
  expect(profile('Owner', defaults, store.flights(), state.reports(), now)).toBeNull();
});

test('regional reports work without ADB and automatic checks stop once travel is resolved', async () => {
  using db = new Database(':memory:', { strict: true });
  const store = createStore(db, 'test');
  const old = {
    ...flight,
    id: crypto.randomUUID(),
    departure: iso(now - 36 * hour),
    arrival: iso(now - 24 * hour),
  };
  const imported: Flight = { ...flight, id: crypto.randomUUID(), source: 'flightaware' };
  store.replace([flight, old, imported]);
  let requests = 0;
  const aero = createAero(db, {
    limit: 400,
    now: Date.now,
    sleep: Bun.sleep,
    send: async () => {
      requests++;
      throw new Error('No network expected');
    },
  }, store.account);
  const checked: string[] = [];
  const monitor = createMonitor(
    db,
    store,
    {
      name: 'AeroDataBox',
      primary: aero,
      regional: {
        usage: () => ({ china: false, chinaCalls: 0, japan: false }),
        async refresh(f): Promise<Report[]> {
          checked.push(f.id);
          return [{ ...report, source: 'TPE', status: 'arrived' }];
        },
      },
    },
    () => defaults,
  );
  await expect(monitor.search({ number: 'BR7', date: flight.date })).rejects.toThrow();
  await expect(monitor.refresh(flight)).rejects.toThrow();
  await monitor.tick();
  await monitor.tick();
  expect(requests).toBe(0);
  expect(monitor.health().message).toBeUndefined();
  expect(checked.sort()).toEqual([flight.id, imported.id].sort());
  expect(store.flight(imported.id)?.outcome).toBe('flown');
  expect(store.flight(flight.id)?.outcome).toBe('flown');
  expect(store.flight(old.id)?.outcome).toBe('review');
  expect(monitor.health().alerts).toBeFalse();
});

test('confirming a search result preserves its gate without another paid lookup; edited routes do not inherit it', async () => {
  using db = new Database(':memory:', { strict: true });
  const store = createStore(db, 'test');
  let clock = now;
  const aero = createAero(db, {
    key: 'fixture',
    limit: 400,
    now: () => clock,
    sleep: async (ms) => {
      clock += ms;
    },
    async send() {
      return Response.json([
        {
          number: 'BR7',
          status: 'Boarding',
          lastUpdatedUtc: iso(now),
          departure: { airport: { iata: 'TPE' }, gate: 'B17', scheduledTime: { local: flight.date + 'T10:00' } },
          arrival: { airport: { iata: 'LHR' } },
        },
      ]);
    },
  }, store.account);
  const monitor = createMonitor(
    db,
    store,
    {
      name: 'AeroDataBox',
      primary: aero,
      regional: {
        usage: () => ({ china: false, chinaCalls: 0, japan: false }),
        refresh: async () => [],
      },
    },
    () => defaults,
  );
  const [selected] = await monitor.search({ number: 'BR7', date: flight.date });
  const [changed] = await monitor.search({ number: 'BR7', date: flight.date });
  store.replace([selected.flight, { ...changed.flight, to: 'CDG' }]);
  monitor.confirmed(store.flights().map((f) => ({ id: f.id, flight: f })));
  expect(monitor.reports()[selected.flight.id][0].gate).toBe('B17');
  expect(monitor.reports()[changed.flight.id]).toBeUndefined();
  expect(aero.usage().used).toBe(4);
});

test('switching to FlightAware drops old observations, respects its status window and never backfills AeroDataBox', async () => {
  using db = new Database(':memory:', { strict: true });
  const store = createStore(db, 'test');
  const upcoming = { ...flight, date: localParts(iso(now), flight.from).date };
  const later = {
    ...flight,
    id: crypto.randomUUID(),
    date: localParts(iso(now + 50 * hour), flight.from).date,
    departure: iso(now + 50 * hour),
    arrival: iso(now + 62 * hour),
  };
  const other: Flight = { ...upcoming, id: crypto.randomUUID(), source: 'aerodatabox', number: 'BR8' };
  store.replace([upcoming, later, other]);
  const old = createObservations(db, store, () => defaults, 'AeroDataBox');
  old.apply(old.watch(upcoming), [{ ...report, terminal: 'OLD' }], false, true, now);
  const primary = createFlightAware(db, {
    key: 'local-test',
    limit: 10,
    now: Date.now,
    async send() {
      return Response.json({
        flights: [
          {
            ident: 'EVA7',
            ident_iata: 'BR7',
            ident_icao: 'EVA7',
            fa_flight_id: 'one-leg',
            origin: { code_iata: flight.from },
            destination: { code_iata: flight.to },
            status: 'Scheduled',
            gate_origin: 'B4',
            scheduled_out: flight.departure,
          },
        ],
      });
    },
  }, store.account);
  const monitor = createMonitor(db, store, { name: 'FlightAware', primary }, () => defaults);
  expect(monitor.reports()).toEqual({});
  await expect(monitor.refresh(later)).rejects.toThrow('48 hours');
  await expect(monitor.refresh(other)).rejects.toThrow('original provider');
  await monitor.tick();
  await monitor.tick();
  expect(primary.usage().used).toBe(1);
  const reports = monitor.reports()[flight.id];
  expect(resolve(reports, now)).toMatchObject({ source: 'FlightAware', gate: 'B4' });
  expect(resolve(reports, now)?.terminal).toBeUndefined();
  expect(publishable(reports, now)).toBeUndefined();
  expect(resolve(reports, now + 7 * hour)).toBeUndefined();
  const switched = createObservations(db, store, () => defaults, 'AeroDataBox');
  expect(switched.reports()).toEqual({});
});

test('push signing identity survives restart and registrations cannot select arbitrary hosts or bad keys', () => {
  using db = new Database(':memory:', { strict: true });
  const origin = 'https://example.invalid';
  const push = createPush(db, 'test', origin);
  const endpoint = `https://web.push.apple.com/${crypto.randomUUID()}`;
  const keys = { auth: Buffer.alloc(16, 1).toString('base64url'), p256dh: webpush.generateVAPIDKeys().publicKey };
  push.subscribe({ endpoint, keys });
  expect(createPush(db, 'test', origin).publicKey).toBe(push.publicKey);
  for (const host of [
    'web.push.apple.com.evil.invalid',
    'web.push.apple.com@evil.invalid',
    '127.0.0.1',
    'web.push.apple.com:444',
  ]) {
    expect(() => push.subscribe({ endpoint: endpoint.replace('web.push.apple.com', host), keys })).toThrow(
      'Invalid push subscription',
    );
  }
  expect(() => push.subscribe({ endpoint, keys: { ...keys, p256dh: 'bad' } })).toThrow(
    'Invalid push subscription',
  );
});

function device() {
  return {
    endpoint: `https://web.push.apple.com/${crypto.randomUUID()}`,
    keys: {
      auth: Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64url'),
      p256dh: webpush.generateVAPIDKeys().publicKey,
    },
  };
}

test('only the complete browser subscription can move private delivery, including when old deliveries expire', async () => {
  using db = new Database(':memory:', { strict: true });
  const origin = 'https://example.invalid';
  const a = createPush(db, 'a', origin);
  const b = createPush(db, 'b', origin);
  const subscription = device();
  a.subscribe(subscription);
  expect(b.publicKey).toBe(a.publicKey);
  b.unsubscribe(subscription.endpoint);
  expect(() => b.subscribe({ ...subscription, keys: device().keys })).toThrow('Invalid push subscription');
  const send = spyOn(webpush, 'sendNotification').mockResolvedValue({ statusCode: 201, headers: {}, body: '' });
  try {
    send.mockRejectedValueOnce(new webpush.WebPushError('Gone', 410, {}, '', subscription.endpoint));
    b.notify(flight.id, false);
    a.notify(flight.id, false);
    b.subscribe(subscription);
    a.unsubscribe(subscription.endpoint);
    await Promise.resolve();
    a.notify(flight.id, false);
    b.notify(flight.id, false);
    const delivered = send.mock.calls.map(([sub, body]) => ({ endpoint: sub.endpoint, ...JSON.parse(String(body)) }));
    expect(delivered).toEqual([
      expect.objectContaining({ endpoint: subscription.endpoint, account: 'a', flightId: flight.id }),
      expect.objectContaining({ endpoint: subscription.endpoint, account: 'b', flightId: flight.id }),
    ]);
    expect(delivered[0].tag).not.toBe(delivered[1].tag);
  } finally {
    send.mockRestore();
  }
});

test('a visitor can follow two owners independently, even when delivery to one link expires', async () => {
  using db = new Database(':memory:', { strict: true });
  const origin = 'https://example.invalid';
  const subscription = device();
  function share(account: string) {
    const store = createStore(db, account);
    store.replace([flight]);
    store.links.manage(origin, { action: 'create', ids: [flight.id] });
    const token = store.links.token(flight.id)!;
    const push = createPush(db, account, origin);
    const change = (action: 'subscribe' | 'status' | 'unsubscribe', link = token) =>
      push.tripPush.change({ token: link, action, subscription }, now + hour);
    return { push, token, change };
  }
  const a = share('a');
  const b = share('b');
  expect(a.change('subscribe', b.token)).toBeUndefined();
  expect(a.change('subscribe')).toBeTrue();
  expect(b.change('subscribe')).toBeTrue();
  b.change('unsubscribe', a.token);
  expect(a.change('status')).toBeTrue();
  const send = spyOn(webpush, 'sendNotification').mockResolvedValue({ statusCode: 201, headers: {}, body: '' });
  try {
    send.mockRejectedValueOnce(new webpush.WebPushError('Gone', 410, {}, '', subscription.endpoint));
    b.push.notifyTrip(a.token);
    a.push.notifyTrip(a.token);
    await Promise.resolve();
    expect(a.change('status')).toBeFalse();
    expect(b.change('status')).toBeTrue();
    b.push.notifyTrip(b.token);
    expect(send.mock.calls.map(([, body]) => JSON.parse(String(body)))).toEqual([{ token: a.token }, { token: b.token }]);
  } finally {
    send.mockRestore();
  }
});
