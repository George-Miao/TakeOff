import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import type { Providers } from '../server/provider';
import { createFlightAware } from '../server/provider/flightaware';
import { localParts } from '../shared/airports';
import type { Flight, Match } from '../shared/model';
import { readReply, type SyncRequest } from '../shared/sync';
import { mcpClient, setup } from './mcp-client';

const planned = { from: 'TPE', to: 'NRT', number: 'BR7', date: '2099-01-01' };
type Saved = { flight: Flight; revision: string };

function ref({ flight, revision }: Saved) {
  return { id: flight.id, revision };
}

async function connect(db: Database, providers?: Providers) {
  const { handle, token, owner } = await setup(db, providers);
  const api = (path: string, body?: unknown) => owner(`/api/${path}`, body);
  const client = await mcpClient(handle, token);
  async function call<T = unknown>(name: string, args: Record<string, unknown> = {}) {
    const reply = await client.callTool({ name, arguments: args });
    if (reply.isError) throw new Error(JSON.stringify(reply.content));
    return reply.structuredContent as T;
  }
  async function sync(request: SyncRequest) {
    return readReply(request, await (await api('sync', request)).json());
  }
  return { api, call, sync, [Symbol.asyncDispose]: () => client.close() };
}

test('MCP preserves device edits, refuses stale writes and syncs updates and tombstones', async () => {
  using db = new Database(':memory:', { strict: true });
  await using session = await connect(db);
  const { call, sync } = session;
  const added = await call<Saved>('add_flight', {
    flight: { ...planned, seat: '2B', notes: 'Remove me', hidden: true },
  });
  const { id } = added.flight;
  const { generation, cursor, rows } = await sync({ cursor: 0 });
  expect(rows).toEqual([{ id, flight: added.flight }]);
  const device = await sync({
    generation, cursor,
    batch: {
      device: crypto.randomUUID(), sequence: 1,
      edits: [{ id, base: added.flight, mine: { ...added.flight, seat: '7A', cabin: 'Business' } }],
    },
  });
  await expect(call('update_flight', { ...ref(added), changes: { seat: '1C' } })).rejects.toThrow('changed');
  await expect(call('delete_flight', ref(added))).rejects.toThrow('changed');
  const latest = await call<Saved>('get_flight', { id });
  expect(latest).toMatchObject({
    flight: { seat: '7A', cabin: 'Business' },
    live: null,
    terminals: { departure: { label: 'Terminal 2', source: 'Usual' } },
  });
  await expect(call('update_flight', { ...ref(latest), changes: { hidden: false } })).rejects.toThrow();
  await expect(call('update_flight', { ...ref(latest), clear: ['date'] })).rejects.toThrow();
  await expect(call('update_flight', {
    ...ref(latest), changes: { seat: '8B' }, clear: ['seat'],
  })).rejects.toThrow('set and clear');
  const edited = await call<Saved>('update_flight', {
    ...ref(latest), changes: { departureGate: ' b7 ', outcome: 'flown' }, clear: ['notes'],
  });
  const updated = await sync({ generation, cursor: device.cursor });
  expect(updated.rows).toEqual([{ id, flight: edited.flight }]);
  expect(edited.flight).toMatchObject({ seat: '7A', cabin: 'Business', departureGate: 'B7', hidden: true });
  expect(edited.flight.notes).toBeUndefined();
  await expect(call('update_flight', {
    ...ref(edited), changes: { departure: '2024-05-02T00:00:00Z', arrival: '2024-05-01T23:00:00Z' },
  })).rejects.toThrow('out of order');
  const moved = await call<Saved>('update_flight', { ...ref(edited), changes: { from: 'ICN' } });
  expect(moved.flight.departureGate).toBeUndefined();
  await expect(call('refresh_flight', { id })).rejects.toThrow('planned');
  await call('delete_flight', ref(moved));
  expect((await sync({ generation, cursor: updated.cursor })).rows).toEqual([{ id }]);
  await expect(call('get_flight', { id })).rejects.toThrow('not found');
});

test('MCP pages upcoming flights and counts only flown records, including private trips', async () => {
  using db = new Database(':memory:', { strict: true });
  await using session = await connect(db);
  const { call } = session;
  await call('add_flight', { flight: { ...planned, date: '2099-01-02', number: 'BR8' } });
  await call('add_flight', { flight: planned });
  await call('add_flight', { flight: { ...planned, date: '2025-01-01', outcome: 'flown' } });
  await call('add_flight', {
    flight: {
      ...planned, date: '2024-03-01', hidden: true, outcome: 'flown', operatingNumber: 'NH27', notes: 'Café by the gate',
      actualDeparture: '2024-03-01T00:00:00Z', actualArrival: '2024-03-01T03:30:00Z',
    }
  });
  expect(await call('list_flights', { upcoming: true, limit: 1 })).toMatchObject({
    total: 2, flights: [{ number: 'BR7' }], nextOffset: 1,
  });
  expect(await call('list_flights', { upcoming: true, limit: 1, offset: 1 })).toMatchObject({
    flights: [{ number: 'BR8' }], nextOffset: null,
  });
  expect(await call('list_flights', {
    outcome: 'flown', number: 'nh 027', from: 'TPE', to: 'NRT', since: '2024-03-01', until: '2024-03-01',
  })).toMatchObject({ total: 1, flights: [{ date: '2024-03-01', hidden: true }] });
  expect(await call('list_flights', { query: 'cafe gate' })).toMatchObject({ total: 1, flights: [{ date: '2024-03-01' }] });
  expect(await call('list_flights', { missing: 'times' })).toMatchObject({ total: 3 });
  await expect(call('list_flights', { limit: 101 })).rejects.toThrow();
  expect(await call('logbook_stats')).toMatchObject({ flights: 2 });
  expect(await call('logbook_stats', { year: 2024 })).toMatchObject({
    flights: 1, duration: { actual: { flights: 1, minutes: 210 } },
  });
});

test('MCP merges whole trips, rejects stale disclosure and only unhides the selected split', async () => {
  using db = new Database(':memory:', { strict: true });
  await using session = await connect(db);
  const { call, api } = session;
  const first = await call<Saved>('add_flight', { flight: { ...planned, hidden: true, muted: true } });
  const middle = await call<Saved>('add_flight', {
    flight: { date: '2099-01-02', from: 'NRT', to: 'LAX' },
  });
  const last = await call<Saved>('add_flight', {
    flight: { date: '2099-01-03', from: 'LAX', to: 'SFO' },
  });
  const pair = await call<Saved>('edit_trip', { ...ref(middle), mergeWith: ref(last) });
  await expect(call('edit_trip', { ...ref(first), mergeWith: ref(last) })).rejects.toThrow('changed');
  const joined = await call<Saved>('edit_trip', { ...ref(first), mergeWith: ref(pair) });
  expect(joined).toMatchObject({
    trip: {
      legs: [first, middle, last].map(({ flight }) => ({
        id: flight.id, tripId: joined.flight.tripId, hidden: true, muted: true,
      }))
    }
  });
  await api('settings', { handle: 'skies', showTrips: true });
  await expect(call('edit_trip', { ...ref(pair), hidden: false })).rejects.toThrow('changed');
  expect(await (await api('profile/skies')).json()).toMatchObject({ trips: [] });
  const selected = await call<Saved>('get_flight', { id: middle.flight.id });
  const detached = await call<Saved>('edit_trip', {
    ...ref(selected), detach: true, hidden: false, muted: false,
  });
  expect(detached.flight.tripId).toBeUndefined();
  const remaining = await call<Saved>('get_flight', { id: first.flight.id });
  expect(remaining).toMatchObject({
    trip: {
      hidden: true, muted: true, legs: [
        { id: first.flight.id }, { id: last.flight.id },
      ]
    }
  });
  await expect(call('edit_trip', { ...ref(remaining), splitBefore: middle.flight.id })).rejects.toThrow();
  await call('edit_trip', { ...ref(remaining), splitBefore: last.flight.id });
  const tail = await call<Saved>('get_flight', { id: last.flight.id });
  expect(tail.flight.tripId).toBeUndefined();
  expect(tail.flight).toMatchObject({ hidden: true, muted: true });
  expect(await (await api('profile/skies')).json()).toMatchObject({ trips: [[{ from: 'NRT', to: 'LAX' }]] });
});

test('deleting the only hidden leg of a synced trip keeps the remaining flight private', async () => {
  using db = new Database(':memory:', { strict: true });
  await using session = await connect(db);
  const { call, api, sync } = session;
  const { generation } = await sync({ cursor: 0 });
  const id = crypto.randomUUID();
  const first: Flight = { ...planned, id, tripId: id, source: 'manual', outcome: 'planned', hidden: true };
  const last: Flight = { ...first, id: crypto.randomUUID(), date: '2099-01-02', hidden: false };
  await sync({
    generation, cursor: 0,
    batch: { device: crypto.randomUUID(), sequence: 1, edits: [{ id, mine: first }, { id: last.id, mine: last }] },
  });
  await api('settings', { handle: 'skies', showTrips: true });
  await call('delete_flight', ref(await call<Saved>('get_flight', { id })));
  expect(await (await api('profile/skies')).json()).toMatchObject({ trips: [] });
  expect(await call('get_flight', { id: last.id })).toMatchObject({ flight: { hidden: true } });
});

test('MCP saves a selected provider match without another lookup and keeps live status separate', async () => {
  using db = new Database(':memory:', { strict: true });
  const departure = new Date(Date.now() + 3_600_000).toISOString();
  const date = localParts(departure, 'TPE').date;
  const primary = createFlightAware(db, {
    key: 'test-only', limit: 10, now: Date.now,
    async send() {
      return Response.json({
        flights: [{
          ident_iata: 'BR7', origin: { code_iata: 'TPE' }, destination: { code_iata: 'NRT' },
          scheduled_out: departure, status: 'Scheduled', gate_origin: 'D14', terminal_origin: '3',
        }]
      });
    },
  }, 'test');
  await using session = await connect(db, { name: 'FlightAware', primary });
  const { call, sync } = session;
  await expect(call('search_flights', { query: { date, from: 'TPE' } })).rejects.toThrow();
  const { matches } = await call<{ matches: Match[] }>('search_flights', { query: { date, number: 'BR7' } });
  const { flight } = matches[0];
  const saved = await call<Saved>('add_flight', { flight });
  expect(saved.flight.id).toBe(flight.id);
  expect(await call('get_flight', { id: flight.id })).toMatchObject({
    live: { source: 'FlightAware', gate: 'D14' },
    terminals: { departure: { label: 'Terminal 3', source: 'Live' } },
  });
  expect((await sync({ cursor: 0 })).rows).toEqual([{ id: flight.id, flight }]);
  await expect(call('add_flight', { flight })).rejects.toThrow();
  expect(primary.usage().used).toBe(1);
  const manual = await call<Saved>('add_flight', { flight: { ...planned, date, departure } });
  expect(await call('refresh_flight', { id: manual.flight.id })).toMatchObject({
    flight: manual.flight, live: { gate: 'D14' },
  });
  expect(primary.usage().used).toBe(2);
});
