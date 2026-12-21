import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { z } from 'zod';
import { createApp } from '../server/app';
import { backupSchema } from '../server/actions';
import { createStore } from '../server/store';
import type { Flight } from '../shared/model';
import { config, issue, mcpClient, origin, request, setup, tokenPath } from './mcp-client';

test('MCP requires its own header on every request; only the signed-in owner can manage tokens', async () => {
  using db = new Database(':memory:', { strict: true });
  const { handle, cookie, owner, token, issuedAt } = await setup(db);
  const authorization = `Bearer ${token}`;
  expect(await (await owner(tokenPath)).json()).toEqual({ url: `${origin}/mcp`, issuedAt });
  expect((await handle(request(tokenPath, issue, { authorization }))).status).toBe(401);
  expect((await handle(request('/api/backup', undefined, { authorization }))).status).toBe(401);
  expect((await handle(request(tokenPath, issue, { cookie, origin: 'https://other.invalid' }))).status).toBe(403);
  expect((await handle(request('/mcp', {}, { authorization, origin: 'https://other.invalid' }))).status).toBe(403);
  for (const req of [
    request('/mcp', {}, { cookie }),
    request('/mcp', {}, { authorization: `Bearer ${config.oidc.clientSecret}` }),
    request(`/mcp?token=${token}`, {}),
    request('/mcp', {}, { authorization: `Basic ${token}` }),
  ]) {
    const response = await handle(req);
    expect(response.status).toBe(401);
    expect(response.headers.get('www-authenticate')).toMatch(/^Bearer /);
  }
  expect((await owner(tokenPath, issue)).status).toBe(409);
  expect((await owner(tokenPath, { action: 'revoke', expected: null })).status).toBe(409);
  expect((await owner(tokenPath, { action: 'issue' })).status).toBe(400);
  const get = await handle(request('/mcp', undefined, { authorization }));
  expect(get.status).toBe(405);
  expect(get.headers.get('allow')).toBe('POST');

  await owner('/api/logout', {});
  const restarted = createApp(db, config);
  const client = await mcpClient(restarted.handle, token);
  expect(client.getServerVersion()?.description).toContain('flights');
  expect(client.getInstructions()).toContain('list_flights');
  const { tools } = await client.listTools();
  expect(tools.find((tool) => tool.name === 'delete_flight')?.annotations?.destructiveHint).toBe(true);
  expect(tools.find((tool) => tool.name === 'list_flights')?.annotations?.readOnlyHint).toBe(true);
  expect(tools.every((tool) => tool.description && tool.inputSchema.type === 'object')).toBe(true);
  await client.close();
  const changed = createApp(db, { ...config, oidc: { ...config.oidc, sub: 'another-user' } });
  expect((await changed.handle(request('/mcp', {}, { authorization }))).status).toBe(401);
});

test('reviewed imports respect choices, detect changes, and reach devices without exposing private fields', async () => {
  using db = new Database(':memory:', { strict: true });
  const { handle, owner, token } = await setup(db);
  const client = await mcpClient(handle, token);
  const call = (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: args });
  const csv = [
    'Date,Airline,Flight,From,To,Notes',
    '2024-01-09,JL,913,HND,OKA,personal note',
    '2099-12-01,KE,84,JFK,ICN,private booking',
  ].join('\n');
  const review = z.object({ review: z.string(), included: z.number(), updates: z.number() });
  const preview = await call('preview_import', { csv });
  expect(preview.structuredContent).toMatchObject({ included: 1 });
  expect(await (await owner('/api/sync', { cursor: 0 })).json()).toMatchObject({ rows: [] });
  const input = { csv, choices: [{ row: 3, choice: 'add' }] };
  const initial = review.parse((await call('preview_import', input)).structuredContent);
  expect(initial.included).toBe(2);
  expect((await call('update_settings', { showTrips: true })).isError).toBe(true);
  expect((await call('update_settings', { handle: 'skies', showTrips: true, delayMinutes: 45 })).structuredContent).toMatchObject({
    settings: { showTrips: true, showStats: false, delayMinutes: 45 },
  });
  expect((await call('import_flights', { ...input, review: initial.review })).isError).toBe(true);
  const allowed = review.parse((await call('preview_import', input)).structuredContent);
  expect((await call('import_flights', { ...input, review: allowed.review })).structuredContent).toMatchObject({ skipped: 0 });
  const sync = await (await owner('/api/sync', { cursor: 0 })).json();
  expect(sync).toMatchObject({
    rows: [
      { flight: { number: 'JL913', outcome: 'flown' } }, { flight: { number: 'KE84', outcome: 'planned' } },
    ]
  });
  expect((await call('preview_import', input)).structuredContent).toMatchObject({ included: 0 });
  const view = (await call('get_public_profile')).structuredContent;
  expect(view).toEqual({ profile: await (await handle(request('/api/profile/skies'))).json() });
  expect(JSON.stringify(view)).not.toMatch(/private booking|personal note|KE84|JL913/);
  const backup = backupSchema.parse(await (await owner('/api/backup')).json());
  const { id } = backup.flights.find((flight) => flight.number === 'JL913')!;
  const ids = [id];
  const shared = await call('trip_link', { action: 'create', ids });
  const { url } = z.object({ url: z.url() }).parse(shared.structuredContent);
  const slug = new URL(url).pathname.split('/').pop()!;
  expect(url).toBe(`${origin}/trip/${slug}`);
  expect(slug).toMatch(/^20240109-HND-OKA-[A-Za-z0-9_-]{8}$/);
  expect(await (await owner('/api/trip-link', { action: 'status', ids })).json()).toEqual({ url });
  await call('trip_link', { action: 'revoke', ids });
  expect((await handle(request('/api/trip', { token: slug }))).status).toBe(404);
  const correction = {
    csv: csv.replace('personal note', 'corrected note'),
    choices: [{ row: 2, choice: id }],
  };
  const update = review.parse((await call('preview_import', correction)).structuredContent);
  expect(update.updates).toBe(1);
  expect((await call('import_flights', { ...correction, review: update.review })).structuredContent).toMatchObject({ updated: 1 });
  expect(await (await owner('/api/backup')).json()).toMatchObject({
    flights: expect.arrayContaining([expect.objectContaining({ id, notes: 'corrected note' })]),
  });
  expect((await call('update_settings', { delayMinutes: 0 })).isError).toBe(true);
  expect((await call('get_settings')).structuredContent).toMatchObject({ settings: { delayMinutes: 45 } });
  await client.close();
});

test('MCP paths and backups round-trip through the app, with private restore and atomic validation', async () => {
  using db = new Database(':memory:', { strict: true });
  const { handle, owner, token } = await setup(db);
  const client = await mcpClient(handle, token);
  const call = (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: args });
  const id = crypto.randomUUID();
  const flight: Flight = { id, from: 'SFO', to: 'LAX', number: 'AA123', date: '2024-02-20', outcome: 'flown', source: 'manual', hidden: true };
  const original = backupSchema.parse(await (await owner('/api/backup')).json());
  await owner('/api/restore', { ...original, flights: [flight] });
  await owner('/api/settings', { handle: 'skies', showStats: true });
  const xml = '<kml><LineString><coordinates>-122.38,37.62 -118.41,33.94</coordinates></LineString></kml>';
  expect((await call('change_track', { id, change: { action: 'upload', xml } })).structuredContent).toMatchObject({
    info: { state: 'ready', track: { source: 'KML' } },
  });
  const exported = await call('export_backup');
  const [{ text }] = z.array(z.object({ text: z.string() })).parse(exported.content);
  expect(text.includes(token)).toBe(false);
  const backup = JSON.parse(text);
  expect(backup).toEqual(await (await owner('/api/backup')).json());
  await call('change_track', { id, change: { action: 'skip' } });
  expect((await call('get_track', { id })).structuredContent).toMatchObject({ info: { state: 'missing' } });
  expect((await call('restore_backup', { backup, confirm: false })).isError).toBe(true);
  const bad = { ...backup, flights: [], tracks: { bad: true } };
  expect((await call('restore_backup', { backup: bad, confirm: true })).isError).toBe(true);
  expect(await (await owner('/api/backup')).json()).toMatchObject({ flights: [flight], settings: { showStats: true } });
  expect((await call('restore_backup', { backup, confirm: true })).structuredContent).toMatchObject({ restored: 1 });
  expect(await (await owner('/api/overview')).json()).toMatchObject({
    settings: { showStats: false }, tracks: { [id]: { track: { source: 'KML' } } },
  });
  expect((await call('search_airports', { query: 'KSFO' })).structuredContent).toMatchObject({
    airports: expect.arrayContaining([expect.objectContaining({ code: 'SFO', tz: 'America/Los_Angeles' })]),
  });
  await client.close();
});

test('one stale flight rolls back all direct edits, including deletions', () => {
  using db = new Database(':memory:', { strict: true });
  const store = createStore(db, 'test');
  const first: Flight = { id: crypto.randomUUID(), from: 'HND', to: 'ICN', date: '2025-01-01', number: 'KE1', outcome: 'flown', source: 'manual' };
  const second = { ...first, id: crypto.randomUUID(), number: 'KE2' };
  store.replace([first, second]);
  expect(() => store.save([
    { id: first.id, base: first },
    { id: second.id, base: { ...second, seat: '8D' }, mine: { ...second, seat: '9F' } },
  ])).toThrow('changed');
  expect(store.flight(first.id)).toEqual(first);
  expect(store.flight(second.id)).toEqual(second);
});
