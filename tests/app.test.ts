import { Database } from 'bun:sqlite';
import { expect, spyOn, test } from 'bun:test';
import webpush from 'web-push';
import { createApp } from '../server/app';
import { readOidc } from '../server/oidc';
import { createOwner } from '../server/owner';
import { createStore } from '../server/store';
import { createAero } from '../server/provider/aerodatabox';
import { createFlightAware } from '../server/provider/flightaware';
import { localParts } from '../shared/airports';
import { defaults, type Flight, type Match } from '../shared/model';

const password = 'test only - never a server secret';
const origin = 'https://test.invalid';
function request(path: string, body?: unknown, cookie?: string) {
  return new Request(origin + '/api/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { cookie: cookie ?? '', origin, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

test('a trip link exposes only the selected legs, without enabling the public profile', async () => {
  using db = new Database(':memory:', { strict: true });
  const { handle } = createApp(db, { password, name: 'Owner', origin });
  const login = await handle(request('login', { password }));
  const cookie = login.headers.get('set-cookie')!.split(';')[0];
  const first: Flight = {
    id: crypto.randomUUID(), tripId: crypto.randomUUID(), date: '2025-01-10', from: 'SFO', to: 'LHR',
    number: 'BA286', source: 'manual', outcome: 'flown', seat: '1A', notes: 'private', departureGate: 'G2',
  };
  const next: Flight = {
    ...first, id: crypto.randomUUID(), from: 'LHR', to: 'CDG', date: '2025-01-11', number: 'BA304',
    source: 'aerodatabox', departure: '2025-01-11T11:00:00Z', departureGate: 'A3', arrivalTerminal: '2B',
  };
  const other = { ...first, id: crypto.randomUUID(), to: 'HND', tripId: undefined };
  const store = createStore(db);
  store.replace([next, other, first]);
  const ids = [next.id, first.id];
  const manage = (action: string, selected = ids) => handle(request('trip-link', { action, ids: selected }, cookie));
  const read = (token: string) => handle(request('trip', { token }));
  expect((await handle(request('trip-link', { action: 'create', ids }))).status).toBe(401);
  expect((await read(first.tripId!)).status).toBe(404);
  expect((await read('')).status).toBe(404);
  expect((await manage('create', [first.id])).status).toBe(409);
  expect((await manage('create', [next.id, other.id])).status).toBe(409);
  const route = '20250110-SFO-CDG';
  for (const previous of [crypto.randomUUID(), route, `${route}-2`]) {
    db.run('INSERT OR REPLACE INTO trip_links (trip, token) VALUES (?, ?)', [first.tripId!, previous]);
    expect(await (await manage('status')).json()).toEqual({ url: null });
    expect((await read(previous)).status).toBe(404);
  }
  const { url } = await (await manage('create')).json() as { url: string };
  const token = new URL(url).pathname.split('/').pop()!;
  expect(url).toBe(`${origin}/trip/${token}`);
  expect(token).toMatch(/^20250110-SFO-CDG-[A-Za-z0-9_-]{8}$/);
  expect((await read(route)).status).toBe(404);
  const changed = token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A');
  expect((await read(changed)).status).toBe(404);
  expect(await (await manage('create', [first.id, next.id])).json()).toEqual({ url });
  expect((await handle(request('profile'))).status).toBe(404);
  await handle(request('settings', { displayName: '  Sky  ' }, cookie));
  expect(await (await read(token)).json()).toEqual({
    name: 'Sky',
    trips: [[
      { from: 'SFO', to: 'LHR', date: first.date, airline: 'BA', outcome: 'flown', departureGate: 'G2' },
      {
        from: 'LHR', to: 'CDG', date: next.date, outcome: 'flown', departure: next.departure,
        departureGate: 'A3', arrivalTerminal: '2B',
      },
    ]],
  });
  await handle(request('settings', { displayName: '' }, cookie));
  expect(await (await read(token)).json()).toMatchObject({ name: '' });
  expect((await handle(request('profile'))).status).toBe(404);
  expect(await (await handle(request('backup', undefined, cookie))).text()).not.toContain(token);
  await manage('revoke');
  expect((await read(token)).status).toBe(404);
  const fresh = await (await manage('create')).json() as { url: string };
  const replacement = new URL(fresh.url).pathname.split('/').pop()!;
  expect(replacement).toMatch(/^20250110-SFO-CDG-2-[A-Za-z0-9_-]{8}$/);
  expect(replacement.slice(-8)).not.toBe(token.slice(-8));
  expect((await read(token)).status).toBe(404);
  expect((await read(replacement)).status).toBe(200);
  store.replace([first, next]);
  expect((await read(replacement)).status).toBe(404);
  const restored = await (await manage('create')).json() as { url: string };
  expect(new URL(restored.url).pathname).toMatch(/^\/trip\/20250110-SFO-CDG-3-[A-Za-z0-9_-]{8}$/);
  expect((await read(replacement)).status).toBe(404);
});

test('anonymous alerts follow only the subscribed link, not the owner or another trip on the same device', async () => {
  using db = new Database(':memory:', { strict: true });
  const now = Date.now();
  const iso = (minutes: number) => new Date(now + minutes * 60_000).toISOString();
  const first: Flight = {
    id: crypto.randomUUID(), tripId: crypto.randomUUID(), from: 'TPE', to: 'HND', date: localParts(iso(10), 'TPE').date,
    departure: iso(10), arrival: iso(210), number: 'BR190', outcome: 'planned', source: 'manual', notes: 'Private',
  };
  const second = { ...first, id: crypto.randomUUID(), from: 'HND', to: 'OKA', departure: iso(250), arrival: iso(380) };
  const other = { ...first, id: crypto.randomUUID(), tripId: undefined, to: 'KIX' };
  const store = createStore(db);
  store.replace([first, second, other]);
  let gate = 0;
  const { handle } = createApp(db, { password, name: 'Owner', origin, contact: 'test@example.org' }, {
    name: 'AeroDataBox',
    primary: createAero(db, { limit: 0, now: Date.now, sleep: Bun.sleep, send: async () => { throw new Error('Unexpected lookup'); } }),
    regional: {
      usage: () => ({ china: false, chinaCalls: 0, japan: false }),
      async refresh() {
        const at = new Date(now + ++gate).toISOString();
        return [{ source: 'TPE', at, fetched: at, validUntil: iso(5), gate: String(gate) }];
      },
    },
  });
  const cookie = (await handle(request('login', { password }))).headers.get('set-cookie')!.split(';')[0];
  const refresh = (f: Flight) => handle(request('refresh', { id: f.id }, cookie));
  function share(...legs: Flight[]) {
    const { url } = store.links.manage(origin, { ids: legs.map((f) => f.id), action: 'create' })!;
    return new URL(url!).pathname.split('/').pop()!;
  }
  const token = share(first, second);
  const otherToken = share(other);
  const device = () => ({
    endpoint: `https://web.push.apple.com/${crypto.randomUUID()}`,
    keys: { auth: Buffer.alloc(16, 1).toString('base64url'), p256dh: webpush.generateVAPIDKeys().publicKey },
  });
  const visitor = device();
  const owner = device();
  const alert = (action: string, link = token, subscription: PushSubscriptionJSON = visitor) =>
    handle(request('trip/push', { token: link, action, subscription }));
  const deliveries: [string, unknown][] = [];
  const send = spyOn(webpush, 'sendNotification').mockImplementation(async (subscription, payload) => {
    deliveries.push([subscription.endpoint, JSON.parse(String(payload))]);
    return { statusCode: 201, headers: {}, body: '' };
  });
  try {
    const view = await (await handle(request('trip', { token }))).json();
    expect(view).toMatchObject({ publicKey: expect.any(String) });
    expect((await handle(request('push', visitor))).status).toBe(401);
    expect((await handle(request('unsubscribe', visitor))).status).toBe(401);
    expect((await alert('subscribe', first.tripId)).status).toBe(404);
    expect((await alert('subscribe', token, { ...visitor, endpoint: 'https://invalid.example/endpoint' })).status).toBe(400);
    expect((await alert('subscribe', token, { ...visitor, expirationTime: now - 1 })).status).toBe(409);
    expect(await (await alert('status')).json()).toEqual({ subscribed: false });
    expect(await (await alert('subscribe')).json()).toEqual({ subscribed: true });
    expect(await (await alert('subscribe')).json()).toEqual({ subscribed: true });
    expect(await (await alert('status', otherToken)).json()).toEqual({ subscribed: false });
    await alert('unsubscribe', token, { ...device(), endpoint: visitor.endpoint });
    expect(await (await alert('status')).json()).toEqual({ subscribed: true });
    await refresh(other);
    expect(deliveries).toEqual([]);
    await refresh(second);
    expect(deliveries.splice(0)).toEqual([[visitor.endpoint, { token }]]);
    await alert('subscribe', otherToken);
    expect(await (await alert('unsubscribe')).json()).toEqual({ subscribed: false });
    await refresh(first);
    expect(deliveries).toEqual([]);
    await refresh(other);
    expect(deliveries.splice(0)).toEqual([[visitor.endpoint, { token: otherToken }]]);
    expect((await handle(request('push', owner, cookie))).ok).toBeTrue();
    await alert('subscribe');
    await refresh(first);
    expect(deliveries.splice(0)).toEqual([
      [owner.endpoint, expect.objectContaining({ flightId: first.id })],
      [visitor.endpoint, { token }],
    ]);
    store.links.manage(origin, { action: 'revoke', ids: [first.id, second.id] });
    expect((await alert('subscribe')).status).toBe(404);
    expect(await (await alert('status', share(first, second))).json()).toEqual({ subscribed: false });
    await refresh(second);
    expect(deliveries.splice(0)).toEqual([[owner.endpoint, expect.objectContaining({ flightId: second.id })]]);
    store.save([{ id: other.id, base: other, mine: { ...other, hidden: true } }]);
    expect((await alert('status', otherToken)).status).toBe(404);
    await refresh(other);
    expect(deliveries).toEqual([[owner.endpoint, expect.objectContaining({ flightId: other.id })]]);
    const backup = await (await handle(request('backup', undefined, cookie))).text();
    expect(backup).not.toContain(visitor.endpoint);
    expect(backup).not.toContain(visitor.keys.auth);
  } finally {
    send.mockRestore();
  }
});

test('missing and incomplete owner configuration fails closed', () => {
  using db = new Database(':memory:', { strict: true });
  const env = {
    OIDC_ISSUER: 'https://login.invalid',
    OIDC_CLIENT_ID: 'takeoff',
    OIDC_CLIENT_SECRET: 'test-only',
    OIDC_SUB: 'Owner',
  };
  expect(() => createOwner(db, { origin })).toThrow('OWNER_PASSWORD');
  for (const key of Object.keys(env)) {
    expect(() => readOidc({ ...env, [key]: '' })).toThrow(key);
  }
  const oidc = readOidc(env)!;
  expect(() => createOwner(db, { origin, oidc, password: 'short' })).toThrow('12 characters');
  expect(() => createOwner(db, { oidc })).toThrow('PUBLIC_URL');
  expect(() => createOwner(db, { origin, oidc: { ...oidc, issuer: 'http://login.invalid' } })).toThrow('OIDC_ISSUER');
});

test('a changed subject or disabled password revokes old devices, not the logbook', async () => {
  using db = new Database(':memory:', { strict: true });
  const oidc = { issuer: 'https://login.invalid', clientId: 'takeoff', clientSecret: 'test-only', sub: 'Owner' };
  const config = { password, name: 'Owner', origin, oidc };
  const app = createApp(db, config);
  const login = await app.handle(request('login', { password }));
  const cookie = login.headers.get('set-cookie')!.split(';')[0];
  await app.handle(request('settings', { delayMinutes: 35 }, cookie));
  const overview = () => request('overview', undefined, cookie);
  expect((await createApp(db, config).handle(overview())).status).toBe(200);
  const changed = { ...oidc, sub: 'owner' };
  const next = createApp(db, { ...config, oidc: changed });
  expect((await next.handle(overview())).status).toBe(401);
  const fresh = await next.handle(request('login', { password }));
  const device = fresh.headers.get('set-cookie')!.split(';')[0];
  expect(await (await next.handle(request('overview', undefined, device))).json()).toMatchObject({
    settings: { delayMinutes: 35 },
  });
  const only = createApp(db, { name: 'Owner', origin, oidc: changed });
  expect((await only.handle(request('overview', undefined, device))).status).toBe(401);
  expect((await only.handle(request('login', { password }))).status).toBe(403);
});

test('signed-out owner and visitors cannot fetch backups, modify sharing or spend calls', async () => {
  using db = new Database(':memory:', { strict: true });
  const { handle } = createApp(db, { password, name: 'Owner', origin });
  expect(await (await handle(request('login'))).json()).toEqual({ password: true, oidc: false });
  expect((await handle(request('oidc/start', {}))).status).toBe(404);
  expect((await handle(request('login', { password: 'wrong' }))).status).toBe(401);
  for (const path of ['backup', 'overview', 'sync', 'settings', 'search', 'refresh']) {
    expect((await handle(request(path, path === 'backup' || path === 'overview' ? undefined : {}))).status).toBe(
      401,
    );
  }
  expect((await handle(request('profile'))).status).toBe(404);
  const login = await handle(request('login', { password }));
  const setCookie = login.headers.get('set-cookie')!;
  expect(setCookie).toMatch(/HttpOnly.*Secure/);
  const cookie = setCookie.split(';')[0];
  const otherOrigin = request('settings', { ...defaults, showTrips: true }, cookie);
  otherOrigin.headers.set('origin', 'https://other.invalid');
  expect((await handle(otherOrigin)).status).toBe(403);
  expect((await handle(request('overview', undefined, cookie))).status).toBe(200);
  await handle(request('logout', {}, cookie));
  expect((await handle(request('backup', undefined, cookie))).status).toBe(401);
});

test('a trip link uses the confirmed FlightAware update without another call or expanding the public profile', async () => {
  using db = new Database(':memory:', { strict: true });
  const departure = new Date(Date.now() + 3_600_000).toISOString();
  const revised = new Date(Date.parse(departure) + 25 * 60_000).toISOString();
  const date = localParts(departure, 'TPE').date;
  const primary = createFlightAware(db, {
    key: 'test-only-credential',
    limit: 1000,
    now: Date.now,
    async send() {
      return Response.json({
        flights: [
          {
            ident: 'EVA7',
            ident_icao: 'EVA7',
            ident_iata: 'BR7',
            fa_flight_id: 'private-flight-id',
            origin: { code_iata: 'TPE' },
            destination: { code_iata: 'LHR' },
            scheduled_out: departure,
            estimated_out: revised,
            status: 'Delayed',
            gate_origin: 'PRIVATE_GATE',
            terminal_origin: '2',
            gate_destination: 'C51',
            terminal_destination: '5',
            registration: 'PRIVATE_TAIL',
            baggage_claim: 'PRIVATE_BELT',
          },
        ],
      });
    },
  });
  const { handle } = createApp(db, { password, name: 'Owner', origin }, { name: 'FlightAware', primary });
  const login = await handle(request('login', { password }));
  const cookie = login.headers.get('set-cookie')!.split(';')[0];
  const query = { number: 'BR7', date };
  expect((await handle(request('search', query))).status).toBe(401);
  const [{ flight }] = (await (await handle(request('search', query, cookie))).json()) as Match[];
  const { generation } = (await (await handle(request('sync', { cursor: 0 }, cookie))).json()) as {
    generation: string;
  };
  const batch = { device: crypto.randomUUID(), sequence: 1, edits: [{ id: flight.id, mine: flight }] };
  const saved = await handle(request('sync', { cursor: 0, generation, batch }, cookie));
  expect(await saved.json()).toMatchObject({ accepted: [true], rows: [{ flight: { source: 'flightaware' } }] });
  const owner = await (await handle(request('overview', undefined, cookie))).json();
  expect(owner).toMatchObject({
    usage: { provider: 'FlightAware', used: 1, limit: 1000 },
    reports: { [flight.id]: [{ source: 'FlightAware', gate: 'PRIVATE_GATE' }] },
    tracks: { [flight.id]: { remoteDisabled: true } },
  });
  expect(JSON.stringify(owner)).not.toMatch(/test-only-credential|private-flight-id/);
  const link = await handle(request('trip-link', { action: 'create', ids: [flight.id] }, cookie));
  const { url } = await link.json() as { url: string };
  const token = new URL(url).pathname.split('/').pop()!;
  expect(token).toMatch(new RegExp(`^${date.replaceAll('-', '')}-TPE-LHR-[A-Za-z0-9_-]{8}$`));
  const itinerary = await (await handle(request('trip', { token }))).json();
  expect(itinerary).toMatchObject({
    trips: [[{
      departure,
      report: {
        status: 'delayed', departure: revised, gate: 'PRIVATE_GATE', terminal: '2', arrivalGate: 'C51', arrivalTerminal: '5',
      },
    }]],
  });
  expect(JSON.stringify(itinerary)).not.toMatch(/BR7|EVA7|private-flight-id|PRIVATE_TAIL|PRIVATE_BELT|test-only-credential/);
  expect(primary.usage().used).toBe(1);
  await handle(request('settings', { showTrips: true }, cookie));
  const shared = await (await handle(request('profile'))).json();
  expect(shared).toMatchObject({ trips: [[{ from: 'TPE', to: 'LHR', airline: 'BR', date, departure }]] });
  expect(JSON.stringify(shared)).not.toMatch(/BR7|PRIVATE_GATE|private-flight-id|flightaware|report/i);
  const backup = await (await handle(request('backup', undefined, cookie))).text();
  expect(backup).not.toMatch(/PRIVATE_GATE|private-flight-id|test-only-credential/);
});

test('restoring a backup is private by default, invalid data does not clear known flights', async () => {
  using db = new Database(':memory:', { strict: true });
  const { handle } = createApp(db, { password, name: 'Owner', origin });
  const login = await handle(request('login', { password }));
  const cookie = login.headers.get('set-cookie')!.split(';')[0];
  const backup = (await (await handle(request('backup', undefined, cookie))).json()) as {
    flights: Flight[];
    settings: typeof defaults;
  };
  const flight: Flight = {
    id: crypto.randomUUID(),
    number: 'PRIV123',
    from: 'HND',
    to: 'NRT',
    date: '2099-01-01',
    outcome: 'planned',
    source: 'manual',
    departureGate: '04A',
    arrivalGate: 'B31',
    notes: 'MUST_NOT_PUBLISH',
    checkFrequency: 'high',
  };
  const settings = { ...defaults, showTrips: true, checkFrequency: 'low' };
  const data = { ...backup, flights: [flight], settings: { ...settings, checkFrequency: undefined } };
  expect((await handle(request('restore', data, cookie))).ok).toBe(true);
  expect((await handle(request('profile'))).status).toBe(404);
  const invalid = await handle(request('restore', { ...data, flights: [flight, flight] }, cookie));
  expect(invalid.status).toBe(400);
  for (const avatar of ['https://example.com/photo.jpg', 'data:image/jpeg;base64,/9j/AAAA']) {
    const badImage = { ...backup, settings: { ...settings, avatar } };
    expect((await handle(request('restore', badImage, cookie))).status).toBe(400);
  }
  expect(await (await handle(request('backup', undefined, cookie))).json()).toMatchObject({
    flights: [flight], settings: { checkFrequency: 'mid' },
  });
  await expect(handle(request('settings', { checkFrequency: 'fast' }, cookie))).rejects.toThrow('checkFrequency');
  const invalidOverride = { ...data, flights: [{ ...flight, checkFrequency: 'fast' }] };
  expect((await handle(request('restore', invalidOverride, cookie))).status).toBe(400);
  await handle(request('settings', settings, cookie));
  const view = await (await handle(request('profile'))).text();
  expect(view).toContain('HND');
  expect(view).not.toMatch(/PRIV123|MUST_NOT_PUBLISH|04A|B31|checkFrequency/);
  await handle(request('settings', { showTrips: false }, cookie));
  await handle(request('settings', { delayMinutes: 35 }, cookie));
  expect((await handle(request('profile'))).status).toBe(404);
  expect(await (await handle(request('overview', undefined, cookie))).json()).toMatchObject({
    settings: { delayMinutes: 35, showTrips: false, checkFrequency: 'low' },
  });
});
