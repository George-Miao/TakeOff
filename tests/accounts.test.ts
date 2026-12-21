import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { accountFor, bindLegacy } from '../server/accounts';
import { createApp } from '../server/app';
import { defaults, type Flight } from '../shared/model';
import type { SyncResponse } from '../shared/sync';
import { config, device, issue, mcpClient, request } from './mcp-client';

const booking: Flight = {
  id: crypto.randomUUID(), tripId: crypto.randomUUID(), from: 'HND', to: 'ICN', date: '2099-01-04',
  number: 'KE1', source: 'manual', outcome: 'planned', notes: 'Original booking',
};
const secret = crypto.randomUUID();
const password = 'legacy test configuration';
const oidc = { ...config.oidc, sub: 'original' };
const identity = { issuer: oidc.issuer, subject: oidc.sub };
const previous = JSON.stringify([password, oidc.issuer, oidc.clientId, oidc.clientSecret, oidc.sub]);
const slug = '20990104-HND-ICN-6NdG43Ub';

function legacy(db: Database, fingerprint = previous) {
  db.exec(`
    CREATE TABLE owner (id INTEGER PRIMARY KEY, password_hash TEXT NOT NULL);
    CREATE TABLE devices (digest TEXT PRIMARY KEY, expires INTEGER NOT NULL);
    CREATE TABLE mcp_token (id INTEGER PRIMARY KEY, digest BLOB NOT NULL, issuedAt TEXT NOT NULL);
    CREATE TABLE flights (version INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, body TEXT);
    CREATE TABLE flight_generation (singleton INTEGER PRIMARY KEY, generation TEXT NOT NULL);
    CREATE TABLE flight_receipts (device TEXT PRIMARY KEY, sequence INTEGER NOT NULL, digest TEXT NOT NULL, accepted TEXT NOT NULL);
    CREATE TABLE preferences (id INTEGER PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE trip_links (trip TEXT PRIMARY KEY, token TEXT UNIQUE NOT NULL);
    CREATE TABLE trip_link_counts (route TEXT PRIMARY KEY, issued INTEGER NOT NULL);
    CREATE TABLE trip_devices (
      token TEXT REFERENCES trip_links(token) ON DELETE CASCADE, endpoint TEXT, p256dh TEXT, auth TEXT, expires INTEGER,
      PRIMARY KEY (token, endpoint)
    );
    CREATE TABLE monitor_devices (endpoint TEXT PRIMARY KEY, p256dh TEXT, auth TEXT, expires INTEGER);
    CREATE TABLE flightaware_requests (at INTEGER NOT NULL, units INTEGER NOT NULL);
    CREATE TABLE aero_requests (at INTEGER PRIMARY KEY, units INTEGER NOT NULL);
  `);
  const generation = crypto.randomUUID();
  const browser = crypto.randomUUID();
  const session = crypto.randomUUID();
  const bearer = 'takeoff_' + 'x'.repeat(43);
  const expires = Date.now() + 86_400_000;
  db.run('INSERT INTO owner VALUES (1, ?)', [Bun.password.hashSync(fingerprint, { algorithm: 'argon2id', memoryCost: 4096, timeCost: 1 })]);
  db.run('INSERT INTO devices VALUES (?, ?)', [Bun.SHA256.hash(session, 'hex'), expires]);
  db.run('INSERT INTO mcp_token VALUES (1, ?, ?)', [Bun.SHA256.hash(bearer), new Date().toISOString()]);
  db.run('INSERT INTO flights VALUES (14, ?, ?)', [booking.id, JSON.stringify(booking)]);
  db.run('INSERT INTO flight_generation VALUES (1, ?)', [generation]);
  db.run("INSERT INTO flight_receipts VALUES (?, 2, 'previous', '[true]')", [browser]);
  db.run('INSERT INTO preferences VALUES (1, ?)', [JSON.stringify({ ...defaults, showTrips: true, showStats: true, delayMinutes: 40 })]);
  db.run('INSERT INTO trip_links VALUES (?, ?)', [booking.tripId!, slug]);
  db.run("INSERT INTO trip_link_counts VALUES ('20990104-HND-ICN', 1)");
  db.run("INSERT INTO trip_devices VALUES (?, 'visitor', 'key', 'auth', ?)", [slug, expires]);
  db.run("INSERT INTO monitor_devices VALUES ('browser', 'key', 'auth', ?)", [expires]);
  db.run('INSERT INTO flightaware_requests VALUES (?, 16)', [Date.now()]);
  db.run('INSERT INTO aero_requests VALUES (?, 6)', [Date.now()]);
  return { generation, browser, bearer, headers: { cookie: `take_off_owner=${session}` } };
}

function client(app: ReturnType<typeof createApp>, headers: ReturnType<typeof device>) {
  const send = (path: string, input?: unknown) => app.handle(request('/api/' + path, input, headers));
  const sync = async (input: unknown) => (await send('sync', input)).json() as Promise<SyncResponse>;
  const link = async (action: string) => (await send('trip-link', { action, ids: [booking.id] })).json() as Promise<{ url: string }>;
  return { send, sync, link };
}

test('exact mixed-password upgrade preserves sessions, capabilities, sync history and trip subscribers, not the public profile', async () => {
  using db = new Database(':memory:', { strict: true });
  const { generation, browser, bearer, headers } = legacy(db);
  const app = createApp(db, { ...config, oidc, password, name: 'Former name' });
  const id = accountFor(db, identity);
  const owner = client(app, { ...headers, 'X-TakeOff-Account': id });
  expect(await (await owner.send('overview')).json()).toMatchObject({
    account: id, legacy: true, usage: { provider: 'None' },
    settings: { displayName: 'Former name', delayMinutes: 40, showTrips: false, showStats: false },
    sources: { providers: { FlightAware: { used: 16 }, AeroDataBox: { used: 6 } } },
  });
  expect((await owner.send('profile')).status).toBe(404);
  expect((await owner.send('profile/logbook')).status).toBe(404);
  expect(await (await owner.send('trip', { token: slug })).json()).toMatchObject({ name: 'Former name', trips: [[{ from: 'HND' }]] });
  expect(db.query('SELECT account FROM monitor_devices').get()).toEqual({ account: id });
  expect(db.query('SELECT account FROM trip_devices').get()).toEqual({ account: id });
  expect(await owner.sync({ cursor: 0 })).toMatchObject({ generation, cursor: 14, rows: [{ flight: booking }] });
  const edit = { id: booking.id, base: booking, mine: { ...booking, seat: '2C' } };
  expect(await owner.sync({ generation, cursor: 14, batch: { device: browser, sequence: 3, edits: [edit] } }))
    .toMatchObject({ accepted: [true], cursor: 15, rows: [{ flight: edit.mine }] });
  const reopened = createApp(db, config);
  const agent = await mcpClient(reopened.handle, bearer);
  try {
    expect((await agent.callTool({ name: 'get_settings' })).structuredContent).toMatchObject({ account: id });
  } finally {
    await agent.close();
  }
  expect(await (await reopened.handle(request('/api/backup', undefined, headers))).json()).toMatchObject({ flights: [edit.mine] });
  expect((await client(reopened, device(db, 'another')).link('status'))).toHaveProperty('error');
  expect((await owner.link('status')).url).toEndWith('/trip/' + slug);
  await owner.link('revoke');
  expect(db.query('SELECT * FROM trip_devices').get()).toBeNull();
  expect(() => bindLegacy(db, identity)).toThrow('No unclaimed logbook');
});

for (const kind of ['changed password', 'changed client', 'no subject', 'password only'] as const) {
  test(`${kind}: data migrates before sign-in; only explicit binding to an empty destination recovers it`, async () => {
    using db = new Database(':memory:', { strict: true });
    const { headers, bearer } = legacy(db, kind === 'password only' ? password : previous);
    if (kind === 'password only') expect(() => createApp(db, { origin: config.origin, password })).toThrow('OIDC');
    const start = kind === 'changed client' ? { ...oidc, clientSecret: 'different' } : kind === 'no subject' ? config.oidc : oidc;
    const app = createApp(db, { ...config, oidc: start, password: kind === 'changed password' ? '' : password });
    expect((await app.handle(request('/api/backup', undefined, headers))).status).toBe(401);
    const first = device(db, identity.subject);
    const empty = client(app, first);
    expect(await (await empty.send('backup')).json()).toMatchObject({ flights: [] });
    expect(await (await empty.send('overview')).json()).toMatchObject({ legacy: false });
    expect((await empty.send('trip', { token: slug })).status).toBe(200);
    const reopened = createApp(db, config);
    const other = device(db, 'other');
    const used = client(reopened, other);
    await used.send('settings', { handle: 'reserved' });
    expect(() => bindLegacy(db, { issuer: identity.issuer, subject: 'other' })).toThrow('not empty');
    const id = bindLegacy(db, identity);
    expect(id).not.toBe(first['X-TakeOff-Account']);
    const bound = createApp(db, config);
    for (const auth of [headers, first]) expect((await bound.handle(request('/api/overview', undefined, auth))).status).toBe(401);
    expect((await bound.handle(request('/mcp', {}, { authorization: `Bearer ${bearer}` }))).status).toBe(401);
    expect(db.query('SELECT * FROM monitor_devices').get()).toBeNull();
    const recovered = client(bound, device(db, identity.subject));
    expect(await (await recovered.send('overview')).json()).toMatchObject({ legacy: true, account: id });
    expect(await (await recovered.send('backup')).json()).toMatchObject({ flights: [booking] });
    expect((await recovered.link('status')).url).toEndWith('/trip/' + slug);
    expect(await (await client(bound, other).send('overview')).json()).toMatchObject({ settings: { handle: 'reserved' } });
  });
}

test('identical flight, trip, outbox and sequence IDs stay independent through edits, public sharing and restore', async () => {
  using db = new Database(':memory:', { strict: true });
  const app = createApp(db, config);
  const first = device(db, 'first');
  const second = device(db, 'second');
  const a = client(app, first);
  const b = client(app, second);
  const one = await a.sync({ cursor: 0 });
  const two = await b.sync({ cursor: 0 });
  expect(two.generation).not.toBe(one.generation);
  const phone = crypto.randomUUID();
  const upload = (generation: string, notes: string) => ({
    cursor: 0, generation, batch: { device: phone, sequence: 1, edits: [{ id: booking.id, mine: { ...booking, notes } }] },
  });
  const input = upload(one.generation, 'A');
  expect(await a.sync(input)).toMatchObject({ accepted: [true], cursor: 1 });
  expect(await b.sync(input)).toMatchObject({ accepted: [], rows: [], generation: two.generation });
  const other = upload(two.generation, 'B');
  expect(await b.sync(other)).toMatchObject({ accepted: [true], cursor: 1 });
  const stale = { ...second, 'X-TakeOff-Account': first['X-TakeOff-Account'] };
  expect((await client(app, stale).send('settings', { displayName: 'A' })).status).toBe(401);
  expect((await client(app, stale).send('backup')).status).toBe(401);
  expect((await client(app, stale).send('session')).status).toBe(401);
  expect(await (await b.send('session')).json()).toEqual({ account: second['X-TakeOff-Account'] });
  expect((await app.handle(request('/api/logout', {}, { cookie: first.cookie }))).status).toBe(401);
  await a.send('settings', { displayName: 'A', handle: 'Clouds', showTrips: true });
  expect((await b.send('settings', { handle: 'clOuds', showStats: true })).status).toBe(409);
  await b.send('settings', { displayName: 'B', handle: 'sunshine', showStats: true });
  const tripA = (await a.link('create')).url;
  const tripB = (await b.link('create')).url;
  expect(tripB).not.toBe(tripA);
  const trip = (url: string) => app.handle(request('/api/trip', { token: url.split('/').pop() }));
  expect(await (await trip(tripA)).json()).toMatchObject({ name: 'A' });
  expect(await (await trip(tripB)).json()).toMatchObject({ name: 'B' });
  await a.send('settings', { handle: 'RAIN' });
  expect((await b.send('profile/clouds')).status).toBe(404);
  expect((await b.send('settings', { handle: 'clouds' })).status).toBe(409);
  expect(await (await b.send('profile/Rain')).json()).toMatchObject({ name: 'A' });
  await a.send('settings', { handle: 'clouds', showTrips: false });
  expect((await b.send('profile/rain')).status).toBe(404);
  expect((await b.send('settings', { handle: 'CLOUDS' })).status).toBe(409);
  expect((await a.link('status')).url).toBe(tripA);
  const backup = await (await b.send('backup')).json() as object;
  expect((await a.send('restore', { ...backup, flights: [] })).ok).toBe(true);
  expect((await trip(tripA)).status).toBe(404);
  expect((await trip(tripB)).status).toBe(200);
  expect(await (await a.send('overview')).json()).toMatchObject({ settings: { handle: 'clouds', showStats: false } });
  expect(await (await b.send('backup')).json()).toEqual(backup);
  expect(await b.sync(other)).toMatchObject({ accepted: [true], generation: two.generation, rows: [{ flight: { notes: 'B' } }] });
});

test('the monitoring cycle only advances admitted logbooks, even after logout', async () => {
  using db = new Database(':memory:', { strict: true });
  const initial = createApp(db, config);
  const a = device(db, 'a');
  const b = device(db, 'b');
  const flight = { ...booking, date: '2020-01-04' };
  for (const auth of [a, b]) {
    const user = client(initial, auth);
    const backup = await (await user.send('backup')).json() as object;
    await user.send('restore', { ...backup, flights: [flight] });
    await user.send('logout', {});
  }
  const restricted = createApp(db, { ...config, oidc: { ...config.oidc, sub: 'b' } });
  restricted.tick();
  const reopened = createApp(db, config);
  const backup = async (subject: string) => (await client(reopened, device(db, subject)).send('backup')).json();
  expect(await backup('a')).toMatchObject({ flights: [{ outcome: 'planned' }] });
  expect(await backup('b')).toMatchObject({ flights: [{ outcome: 'review' }] });
  reopened.tick();
  expect(await backup('a')).toMatchObject({ flights: [{ outcome: 'review' }] });
});

test('exclusion keeps public shares and settings but never reactivates old credentials', async () => {
  using db = new Database(':memory:', { strict: true });
  const app = createApp(db, { ...config, secret });
  const a = device(db, 'a');
  const b = device(db, 'b');
  const owner = client(app, a);
  const backup = await (await owner.send('backup')).json() as object;
  await owner.send('restore', { ...backup, flights: [booking] });
  await owner.send('settings', { handle: 'alice', showTrips: true });
  const { url } = await owner.link('create');
  const key = crypto.randomUUID();
  await owner.send('source', { provider: 'FlightAware', key, limit: 32 });
  const token = async (user: typeof owner) => (await (await user.send('mcp/token', issue)).json() as { token: string }).token;
  const oldToken = await token(owner);
  const otherToken = await token(client(app, b));
  const agent = await mcpClient(app.handle, oldToken);
  try {
    const overview = await agent.callTool({ name: 'get_settings' });
    expect(overview.structuredContent).toMatchObject({ account: a['X-TakeOff-Account'], usage: { provider: 'FlightAware' } });
    expect(JSON.stringify(overview)).not.toContain(key);
    expect((await agent.callTool({ name: 'update_settings', arguments: { key, provider: 'None' } })).isError).toBe(true);
    expect(JSON.stringify(await agent.callTool({ name: 'export_backup' }))).not.toContain(key);
  } finally {
    await agent.close();
  }
  const excluded = createApp(db, { ...config, oidc: { ...config.oidc, sub: 'b' }, secret });
  const scoped = client(excluded, a);
  expect((await scoped.send('overview')).status).toBe(401);
  expect((await scoped.send('profile/alice')).ok).toBe(true);
  expect((await scoped.send('trip', { token: url.split('/').pop() })).ok).toBe(true);
  const otherAgent = await mcpClient(excluded.handle, otherToken);
  try {
    expect((await otherAgent.callTool({ name: 'get_settings' })).structuredContent).toMatchObject({
      account: b['X-TakeOff-Account'], usage: { provider: 'None' },
    });
    expect(JSON.stringify(await otherAgent.callTool({ name: 'export_backup' }))).not.toContain(booking.notes!);
  } finally {
    await otherAgent.close();
  }
  const restored = createApp(db, { ...config, secret });
  expect((await restored.handle(request('/mcp', {}, { authorization: `Bearer ${oldToken}` }))).status).toBe(401);
  expect(await (await client(restored, device(db, 'a')).send('overview')).json()).toMatchObject({
    account: a['X-TakeOff-Account'], usage: { provider: 'FlightAware', limit: 32 },
  });
  const issuer = 'https://different.invalid';
  const moved = createApp(db, { ...config, oidc: { ...config.oidc, issuer } });
  const fresh = client(moved, device(db, 'a', issuer));
  expect(await (await fresh.send('backup')).json()).toMatchObject({ flights: [] });
  expect((await client(moved, a).send('overview')).status).toBe(401);
});
