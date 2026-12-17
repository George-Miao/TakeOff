import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { createApp } from '../server/app';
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

test('signed-out owner and visitors cannot fetch backups, modify sharing or spend calls', async () => {
  using db = new Database(':memory:', { strict: true });
  const { handle } = createApp(db, { password, name: 'Owner', origin });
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

test('confirming a FlightAware search retains its private gate without another billable call', async () => {
  using db = new Database(':memory:', { strict: true });
  const departure = new Date(Date.now() + 3_600_000).toISOString();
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
            status: 'Scheduled',
            gate_origin: 'PRIVATE_GATE',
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
  await handle(request('settings', { showTrips: true }, cookie));
  expect(await (await handle(request('profile'))).json()).toMatchObject({ trips: [] });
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
    notes: 'MUST_NOT_PUBLISH',
  };
  const settings = { ...defaults, showTrips: true };
  const data = { ...backup, flights: [flight], settings };
  expect((await handle(request('restore', data, cookie))).ok).toBe(true);
  expect((await handle(request('profile'))).status).toBe(404);
  const invalid = await handle(request('restore', { ...data, flights: [flight, flight] }, cookie));
  expect(invalid.status).toBe(400);
  expect(await (await handle(request('backup', undefined, cookie))).json()).toMatchObject({ flights: [flight] });
  await handle(request('settings', settings, cookie));
  const view = await (await handle(request('profile'))).text();
  expect(view).toContain('HND');
  expect(view).not.toMatch(/PRIV123|MUST_NOT_PUBLISH/);
  await handle(request('settings', { showTrips: false }, cookie));
  await handle(request('settings', { delayMinutes: 35 }, cookie));
  expect((await handle(request('profile'))).status).toBe(404);
  expect(await (await handle(request('overview', undefined, cookie))).json()).toMatchObject({
    settings: { delayMinutes: 35, showTrips: false },
  });
});
