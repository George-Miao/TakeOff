import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { createStore } from '../server/store';
import type { Flight } from '../shared/model';
import { maxPage, readReply, receive, resolveEdit, stage, type Edit } from '../shared/sync';

const flight: Flight = {
  id: 'dc72cf73-568a-4e15-b27e-a8635ec4a74c',
  number: 'BA7',
  date: '2026-05-06',
  from: 'LHR',
  to: 'HND',
  source: 'manual',
  outcome: 'planned',
  seat: '12F',
  notes: 'Lunch',
};

function open(db: Database) {
  const store = createStore(db, 'test');
  store.replace([flight]);
  const { generation, cursor } = store.sync({ cursor: 0 });
  return { store, generation, cursor };
}

test('link access follows schedule edits but not hiding, regrouping or reusing flight IDs', () => {
  using db = new Database(':memory:');
  const { store, generation, cursor } = open(db);
  const { id } = flight;
  const ids = [id];
  const issue = () => new URL(store.links.manage('https://test.invalid', { action: 'create', ids })!.url!).pathname.split('/').pop()!;
  const original = issue();
  const updated = { ...flight, departure: '2026-05-06T11:00:00Z' };
  store.save([{ id, base: flight, mine: updated }]);
  expect(store.links.read(original)?.[0].departure).toBe(updated.departure);
  const hidden = { ...updated, hidden: true };
  store.sync({
    generation, cursor,
    batch: { device: crypto.randomUUID(), sequence: 1, edits: [{ id, base: updated, mine: hidden }] },
  });
  expect(store.links.manage('https://test.invalid', { action: 'create', ids })).toBeUndefined();
  store.save([{ id, base: hidden, mine: updated }]);
  expect(store.links.read(original)).toBeFalsy();
  const beforeMerge = issue();
  const other = { ...updated, id: crypto.randomUUID(), tripId: id };
  store.save([{ id: other.id, mine: other }]);
  expect(store.links.read(beforeMerge)).toBeFalsy();
  const joined = store.links.manage('https://test.invalid', { action: 'create', ids: [id, other.id] })!;
  store.save([{ id: other.id, base: other, mine: { ...other, tripId: undefined } }]);
  expect(store.links.read(new URL(joined.url!).pathname.split('/').pop()!)).toBeFalsy();
  const beforeDelete = issue();
  store.save([{ id, base: updated }]);
  store.save([{ id, mine: updated }]);
  expect(store.links.read(beforeDelete)).toBeFalsy();
});

test('same-day links count issued trips per route, not saved flights or currently active links', () => {
  using db = new Database(':memory:');
  const store = createStore(db, 'test');
  const second = { ...flight, id: crypto.randomUUID(), number: 'BA5' };
  const third = { ...flight, id: crypto.randomUUID(), number: 'BA9' };
  const reverse = { ...flight, id: crypto.randomUUID(), from: 'HND', to: 'LHR' };
  const tomorrow = { ...flight, id: crypto.randomUUID(), date: '2026-05-07' };
  store.replace([flight, second, third, reverse, tomorrow]);
  const origin = 'https://test.invalid';
  const issue = (f: Flight, source = store) => {
    const link = source.links.manage(origin, { action: 'create', ids: [f.id] })!;
    return new URL(link.url!).pathname.split('/').pop()!;
  };
  const firstLink = issue(second);
  const nextLink = issue(flight);
  expect(firstLink).toMatch(/^20260506-LHR-HND-[A-Za-z0-9_-]{8}$/);
  expect(nextLink).toMatch(/^20260506-LHR-HND-2-[A-Za-z0-9_-]{8}$/);
  expect(issue(second)).toBe(firstLink);
  expect(store.links.read(firstLink)?.[0].id).toBe(second.id);
  expect(store.links.read(nextLink)?.[0].id).toBe(flight.id);
  expect(issue(reverse)).toMatch(/^20260506-HND-LHR-[A-Za-z0-9_-]{8}$/);
  expect(issue(tomorrow)).toMatch(/^20260507-LHR-HND-[A-Za-z0-9_-]{8}$/);
  store.links.manage(origin, { action: 'revoke', ids: [flight.id] });
  const reopened = createStore(db, 'test');
  expect(issue(second, reopened)).toBe(firstLink);
  const thirdLink = issue(third, reopened);
  expect(thirdLink).toMatch(/^20260506-LHR-HND-3-[A-Za-z0-9_-]{8}$/);
  expect(reopened.links.read(nextLink)).toBeFalsy();
  expect(reopened.links.read(thirdLink)?.[0].id).toBe(third.id);
});

test('a contested seat is reviewed without discarding either independent edit', () => {
  using db = new Database(':memory:');
  const { store, generation, cursor } = open(db);
  const server = { ...flight, seat: '5A', cabin: 'business' };
  const mine = { ...flight, seat: '15C', notes: 'Vegetarian' };
  const edit = { id: flight.id, base: flight, mine };
  store.sync({
    generation,
    cursor,
    batch: {
      device: crypto.randomUUID(),
      sequence: 1,
      edits: [{ ...edit, mine: server }],
    },
  });
  const device = crypto.randomUUID();
  const reply = store.sync({ generation, cursor, batch: { device, sequence: 1, edits: [edit] } });
  expect(reply.accepted).toEqual([false]);
  expect(store.flight(flight.id)).toEqual(server);

  const draft = stage(receive(undefined, { id: flight.id, flight }), edit, true);
  const review = receive(draft, reply.rows[0]);
  expect(review?.conflict).toEqual({
    id: flight.id,
    fields: ['seat'],
    mine: { ...mine, cabin: 'business' },
    server: { ...server, notes: 'Vegetarian' },
  });
  const choice = resolveEdit(review, review!.conflict!, 'server');
  store.sync({
    generation,
    cursor: reply.cursor,
    batch: {
      device,
      sequence: 2,
      edits: [{ id: flight.id, base: choice?.server, mine: choice?.mine }],
    },
  });
  expect(store.flight(flight.id)).toEqual({ ...server, notes: 'Vegetarian' });
});

test('a removed field, a seat assignment and automatic completion merge on reconnect', () => {
  using db = new Database(':memory:');
  const { store, generation, cursor } = open(db);
  const { notes, ...withoutNotes } = flight;
  store.sync({
    generation,
    cursor,
    batch: {
      device: crypto.randomUUID(),
      sequence: 1,
      edits: [{ id: flight.id, base: flight, mine: withoutNotes }],
    },
  });
  store.setOutcome(flight.id, 'flown');
  const edited = { ...flight, seat: '1A' };
  const update = store.sync({
    generation,
    cursor,
    batch: {
      device: crypto.randomUUID(),
      sequence: 1,
      edits: [{ id: flight.id, base: flight, mine: edited }],
    },
  });
  expect(update.accepted).toEqual([true]);
  expect(store.flight(flight.id)).toEqual({ ...withoutNotes, outcome: 'flown', seat: '1A' });
  expect(update.rows[0].flight).not.toHaveProperty('notes');
  expect(store.sync({ generation, cursor: update.cursor }).rows).toEqual([]);
});

test('a deleted property conflicts with a change to that property', () => {
  using db = new Database(':memory:');
  const { store, generation, cursor } = open(db);
  const { notes, ...mine } = flight;
  const server = { ...flight, notes: 'Dinner' };
  const edit = { id: flight.id, base: flight, mine };
  store.sync({
    generation,
    cursor,
    batch: {
      device: crypto.randomUUID(),
      sequence: 1,
      edits: [{ ...edit, mine: server }],
    },
  });
  const reply = store.sync({
    generation,
    cursor,
    batch: {
      device: crypto.randomUUID(),
      sequence: 1,
      edits: [edit],
    },
  });
  const review = receive(stage(receive(undefined, { id: flight.id, flight }), edit, false), reply.rows[0]);
  expect(review?.conflict).toEqual({ id: flight.id, mine, server, fields: ['notes'] });
  expect(store.flight(flight.id)).toEqual(server);
});

test('an offline edit cannot resurrect a deletion without the owner choosing it', () => {
  using db = new Database(':memory:');
  const { store, generation, cursor } = open(db);
  const id = flight.id;
  const mine = { ...flight, seat: '3C' };
  const device = crypto.randomUUID();
  const edit = { id, base: flight, mine };
  const local = stage(receive(undefined, { id, flight }), edit, false);
  store.sync({
    generation,
    cursor,
    batch: {
      device: crypto.randomUUID(),
      sequence: 1,
      edits: [{ id, base: flight }],
    },
  });
  const reply = store.sync({ generation, cursor, batch: { device, sequence: 1, edits: [edit] } });
  expect(reply.accepted).toEqual([false]);
  expect(store.flights()).toEqual([]);
  const review = receive(local, reply.rows[0]);
  expect(review?.conflict?.fields).toEqual(['deletion']);
  expect(resolveEdit(review, review!.conflict!, 'server')).toBeUndefined();
  const choice = resolveEdit(review, review!.conflict!, 'mine');
  store.sync({
    generation,
    cursor: reply.cursor,
    batch: {
      device,
      sequence: 2,
      edits: [{ id, base: choice?.server, mine: choice?.mine }],
    },
  });
  expect(store.flight(id)).toEqual(mine);
});

test('a queued deletion is reviewed against an intervening edit, not the old base', () => {
  using db = new Database(':memory:');
  const { store, generation, cursor } = open(db);
  const id = flight.id;
  const device = crypto.randomUUID();
  const edit = { id, base: flight };
  store.setOutcome(id, 'review');
  const reply = store.sync({ generation, cursor, batch: { device, sequence: 1, edits: [edit] } });
  const review = receive(stage(receive(undefined, { id, flight }), edit, false), reply.rows[0]);
  expect(review?.conflict).toEqual({
    id,
    mine: undefined,
    server: { ...flight, outcome: 'review' },
    fields: ['deletion'],
  });
  expect(store.flight(id)?.outcome).toBe('review');
  const choice = resolveEdit(review, review!.conflict!, 'mine');
  store.sync({
    generation,
    cursor: reply.cursor,
    batch: {
      device,
      sequence: 2,
      edits: [{ id, base: choice?.server, mine: choice?.mine }],
    },
  });
  const other = store.sync({ generation, cursor });
  expect(other.rows).toEqual([{ id, flight: undefined }]);
  expect(store.sync({ generation, cursor: other.cursor }).rows).toEqual([]);
});

test('retry after a lost response cannot overwrite a later change back to the original seat', () => {
  using db = new Database(':memory:');
  const { store, generation, cursor } = open(db);
  const changed = { ...flight, seat: '1A' };
  const id = flight.id;
  const request = {
    generation,
    cursor,
    batch: {
      device: crypto.randomUUID(),
      sequence: 1,
      edits: [{ id, base: flight, mine: changed }],
    },
  };
  const first = store.sync(request);
  const later = store.sync({
    generation,
    cursor: first.cursor,
    batch: {
      device: crypto.randomUUID(),
      sequence: 1,
      edits: [{ id, base: changed, mine: flight }],
    },
  });
  const replay = createStore(db, 'test').sync(request);
  expect(replay.accepted).toEqual([true]);
  expect(replay.rows[0].flight).toEqual(flight);
  expect(replay.cursor).toBe(later.cursor);
  expect(store.flight(id)).toEqual(flight);
});

test('undo during a request survives its acknowledgement and receives independent changes', () => {
  using db = new Database(':memory:');
  const { store, generation, cursor } = open(db);
  const device = crypto.randomUUID();
  const id = flight.id;
  const mine = { ...flight, seat: '1A' };
  const edit = { id, base: flight, mine };
  const sending = stage(receive(undefined, { id, flight }), edit, false);
  const undone = stage(sending, { id, base: mine, mine: flight }, true);
  store.setOutcome(id, 'flown');
  const reply = store.sync({ generation, cursor, batch: { device, sequence: 1, edits: [edit] } });
  const queued = receive(undone, reply.rows[0], edit);
  expect(queued?.mine).toEqual({ ...flight, outcome: 'flown' });
  store.sync({
    generation,
    cursor: reply.cursor,
    batch: {
      device,
      sequence: 2,
      edits: [{ id, base: queued?.server, mine: queued?.mine }],
    },
  });
  expect(store.flight(id)).toEqual({ ...flight, outcome: 'flown' });
});

test('deleting a new flight while the add is in flight queues a real tombstone', () => {
  const id = flight.id;
  const add = { id, mine: flight };
  const created = stage(undefined, add, false);
  const deleted = stage(created, { id, base: flight }, true);
  const queued = receive(deleted, { id, flight }, add);
  expect(queued?.mine).toBeUndefined();
  expect(queued?.server).toEqual(flight);
  expect(receive(queued, { id }, { id, base: flight })).toBeUndefined();
});

test('a restored backup replaces clean snapshots and invalidates even otherwise mergeable edits', () => {
  using db = new Database(':memory:');
  const { store, generation, cursor } = open(db);
  const restored = { ...flight, seat: '7F' };
  const mine = { ...flight, notes: 'Dinner' };
  store.replace([restored]);
  const stale = store.sync({
    generation,
    cursor,
    batch: {
      device: crypto.randomUUID(),
      sequence: 1,
      edits: [{ id: flight.id, base: flight, mine }],
    },
  });
  expect(stale.generation).not.toBe(generation);
  expect(stale.accepted).toEqual([]);
  expect(store.flights()).toEqual([restored]);
  const pending = receive({ id: flight.id, mine, state: 'restoring' }, stale.rows[0]);
  expect(pending?.conflict).toEqual({ id: flight.id, mine, server: restored, fields: ['restore'] });
  expect(receive({ id: flight.id, mine, state: 'restoring' }, { id: flight.id })?.conflict?.fields).toEqual([
    'restore',
  ]);
});

test('a malformed batch or duplicate backup rolls back all flights and leaves the old cursor valid', () => {
  using db = new Database(':memory:');
  const { store, generation, cursor } = open(db);
  const device = crypto.randomUUID();
  const edit = { id: flight.id, base: flight, mine: { ...flight, seat: '3C' } };
  expect(() =>
    store.sync({
      generation,
      cursor,
      batch: {
        device,
        sequence: 1,
        edits: [edit, { id: crypto.randomUUID(), mine: flight }],
      },
    }),
  ).toThrow();
  expect(() => store.replace([edit.mine, edit.mine])).toThrow();
  expect(store.flights()).toEqual([flight]);
  expect(store.sync({ generation, cursor })).toMatchObject({ generation, cursor, rows: [] });
  const edits: Edit[] = [edit];
  const request = { generation, cursor, batch: { device, sequence: 1, edits } };
  const reply = store.sync(request);
  expect(reply.accepted).toEqual([true]);
  expect(() => readReply(request, { ...reply, rows: [] })).toThrow();
});

test('paged reconnect catches updates to already delivered rows without skipping later flights', () => {
  using db = new Database(':memory:');
  const store = createStore(db, 'test');
  const items = Array.from({ length: maxPage + 2 }, () => ({ ...flight, id: crypto.randomUUID() }));
  store.replace(items);
  const first = store.sync({ cursor: 0 });
  expect(first.more).toBe(true);
  store.setOutcome(first.rows[0].id, 'flown');
  const second = store.sync({ generation: first.generation, cursor: first.cursor });
  const seen = new Map([...first.rows, ...second.rows].map((row) => [row.id, row.flight]));
  expect(second.more).toBe(false);
  expect(new Set(seen.keys())).toEqual(new Set(items.map((item) => item.id)));
  expect(seen.get(first.rows[0].id)?.outcome).toBe('flown');
});
