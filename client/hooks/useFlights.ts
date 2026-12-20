import { openDB, type DBSchema, type IDBPDatabase, type IDBPObjectStore } from 'idb';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { v4 as uuid } from 'uuid';
import { flightSchema, type Flight } from '@shared/model';
import {
  maxBytes,
  maxEdits,
  readReply,
  receive,
  resolveEdit,
  stage,
  syncedFlight,
  type Conflict,
  type Edit,
  type LocalRow,
  type SyncRequest,
  type SyncResponse,
} from '@shared/sync';
import { api } from '@/utils/api';
import { mockPreview } from '@/utils/device';


interface Device extends SyncRequest {
  id: string;
  sequence: number;
  revision: number;
  more: boolean;
}
interface FlightsDB extends DBSchema {
  meta: { key: string; value: Device };
  flights: { key: string; value: LocalRow; indexes: { state: LocalRow['state'] } };
}
type Rows = IDBPObjectStore<FlightsDB, ['meta', 'flights'], 'flights', 'readwrite'>;
interface Delta {
  updates: Map<string, LocalRow | undefined>;
  reset: boolean;
  writeMeta: boolean;
}
interface View {
  flights: Flight[];
  conflicts: Conflict[];
  pending: number;
  ready: boolean;
  error?: string;
}
interface Replica {
  snapshot(): View;
  subscribe(listener: () => void): () => void;
  sync(): Promise<void>;
  save(view: View, flights: Flight[], remove?: string[]): Promise<void>;
  resolve(view: View, id: string, choice: 'mine' | 'server'): Promise<void>;
  dispose(): void;
}

const dbName = mockPreview ? 'take-off-mock-flights' : 'take-off-flights';
const stores: ['meta', 'flights'] = ['meta', 'flights'];
const empty: View = { flights: [], conflicts: [], pending: 0, ready: false };
let connection: Promise<IDBPDatabase<FlightsDB>> | undefined;
let active: Replica | undefined;
let clearing: Promise<void> | undefined;

function database() {
  connection ??= openDB<FlightsDB>(dbName, 1, {
    upgrade(db) {
      db.createObjectStore('meta');
      db.createObjectStore('flights', { keyPath: 'id' }).createIndex('state', 'state');
    },
    blocking() {
      void connection?.then((db) => db.close());
      connection = undefined;
    },
    terminated() {
      connection = undefined;
    },
  }).catch((error) => {
    connection = undefined;
    throw error;
  });
  return connection;
}

// Persist the exact outbox before POST. Any tab can resend it after a lost
// response or browser shutdown, while newer edits remain in the flight rows.
async function prepare(device: Device, rows: Rows, delta: Delta): Promise<SyncRequest | undefined> {
  if (navigator.onLine === false) return;
  if (device.generation && !device.more && !device.batch) {
    const queued = await rows.index('state').getAll('queued', maxEdits);
    if (queued.length) {
      const edits: Edit[] = [];
      const encoder = new TextEncoder();
      let remaining = maxBytes - 256;
      for (const { id, server: base, mine } of queued) {
        const edit = { id, base, mine };
        remaining -= encoder.encode(JSON.stringify(edit)).length + 1;
        if (remaining < 0) break;
        edits.push(edit);
      }
      device.batch = { device: device.id, sequence: device.sequence + 1, edits };
      delta.writeMeta = true;
    }
  }
  return { cursor: device.cursor, generation: device.generation, batch: device.batch };
}

async function integrate(device: Device, rows: Rows, delta: Delta, sent: SyncRequest, reply: SyncResponse) {
  if (
    device.generation !== sent.generation ||
    device.cursor !== sent.cursor ||
    device.batch?.sequence !== sent.batch?.sequence
  )
    return true; // Another tab already advanced.

  const reset = !!sent.generation && sent.generation !== reply.generation;
  const accepted = new Map<string, Edit>();
  if (reset) {
    // Do not assume a missing row was deleted until the final restore page.
    // Clean snapshots disappear immediately; every outstanding edit is held
    // for comparison, including a local addition and an unsent deletion.
    delta.reset = true;
    device.sequence = 0;
    const dirty = await rows.index('state').getAll(IDBKeyRange.lowerBound('clean', true));
    for (const row of dirty) delta.updates.set(row.id, { id: row.id, mine: row.mine, state: 'restoring' });
  } else if (sent.batch) {
    device.sequence = sent.batch.sequence;
    sent.batch.edits.forEach((edit, i) => {
      if (reply.accepted[i]) accepted.set(edit.id, edit);
    });
  }

  const previous = reset ? undefined : await Promise.all(reply.rows.map((row) => rows.get(row.id)));
  for (const [i, row] of reply.rows.entries()) {
    const current = previous ? previous[i] : delta.updates.get(row.id);
    delta.updates.set(row.id, receive(current, row, accepted.get(row.id)));
  }
  if (!reply.more && (reset || device.more)) {
    const remaining = reset ? delta.updates.values() : await rows.index('state').getAll('restoring');
    for (const row of remaining) {
      if (row?.state === 'restoring' && (reset || !delta.updates.has(row.id))) {
        delta.updates.set(row.id, receive(row, { id: row.id }));
      }
    }
  }
  if (
    device.generation !== reply.generation ||
    device.cursor !== reply.cursor ||
    device.more !== reply.more ||
    device.batch
  ) {
    device.generation = reply.generation;
    device.cursor = reply.cursor;
    device.more = reply.more;
    delete device.batch;
    delta.writeMeta = true;
  }
  return reply.more;
}

function createReplica(): Replica {
  const records = new Map<string, LocalRow>();
  const listeners = new Set<() => void>();
  let view = empty;
  let channel: BroadcastChannel | undefined;
  let id: string | undefined;
  let revision = -1;
  let disposed = false;
  let running: Promise<void> | undefined;
  let again = false;
  let queued = false;

  function publish(next: View) {
    view = next;
    for (const listener of listeners) listener();
  }

  function dispose() {
    disposed = true;
    channel?.close();
    records.clear();
    if (active === replica) active = undefined;
    publish(empty);
  }

  // The device ID fences off delayed responses (including in other tabs)
  // after clear. Network work never holds an IndexedDB transaction open.
  async function transact<T>(work: (device: Device, rows: Rows, delta: Delta) => Promise<T>): Promise<T> {
    if (clearing) await clearing;
    const db = await database();
    if (disposed) throw new Error('This device was cleared.');
    const tx = db.transaction(stores, 'readwrite', { durability: 'strict' });
    const meta = tx.objectStore('meta');
    const rows = tx.objectStore('flights');
    const delta: Delta = { updates: new Map(), reset: false, writeMeta: false };
    let device: Device;
    let reload: LocalRow[] | undefined;
    let result: T;
    try {
      const stored = await meta.get('device');
      if (id && id !== stored?.id) {
        dispose();
        throw new Error('This device was cleared.');
      }
      device = stored ?? { id: uuid(), revision: 0, cursor: 0, sequence: 0, more: false };
      if (revision !== device.revision) reload = await rows.getAll();
      result = await work(device, rows, delta);
      if (delta.reset) await rows.clear();
      if (delta.reset || delta.updates.size) {
        device.revision++;
        delta.writeMeta = true;
        const writes = [];
        for (const [key, row] of delta.updates) writes.push(row ? rows.put(row) : rows.delete(key));
        await Promise.all(writes);
      }
      if (!stored || delta.writeMeta) await meta.put(device, 'device');
      await tx.done;
    } catch (error) {
      // Aborted requests may have already rolled the transaction back.
      try {
        tx.abort();
      } catch (cause) {
        if (!(cause instanceof DOMException && cause.name === 'InvalidStateError')) throw cause;
      }
      await tx.done.catch(() => undefined);
      throw error;
    }
    if (disposed) throw new Error('This device was cleared.');
    if (!id) {
      id = device.id;
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel(dbName);
        channel.onmessage = (event) => {
          if (event.data.device !== id) return;
          if (event.data.clear) dispose();
          else if (event.data.revision > revision) void sync();
        };
      }
    }
    revision = device.revision;
    if (reload || delta.reset || delta.updates.size) {
      if (delta.reset || reload) records.clear();
      if (reload && !delta.reset) for (const row of reload) records.set(row.id, row);
      for (const [key, row] of delta.updates) {
        if (row) records.set(key, row);
        else records.delete(key);
      }
      if (delta.reset || delta.updates.size) channel?.postMessage({ device: id, revision });
      // A new device has no snapshot yet. Don't flash an empty itinerary before its first reply.
      if (!view.ready && !device.generation && !records.size) return result;
      const next: View = { flights: [], pending: 0, ready: true, conflicts: [], error: view.error };
      queued = false;
      for (const row of records.values()) {
        if (row.mine) next.flights.push(row.mine);
        if (row.state !== 'clean') next.pending++;
        if (row.state === 'queued') queued = true;
        if (row.conflict) next.conflicts.push(row.conflict);
      }
      publish(next);
    }
    return result;
  }

  async function drain() {
    try {
      do {
        again = false;
        try {
          const sent = await transact(prepare);
          if (sent && !disposed) {
            const result = await api<unknown>('/api/sync', sent);
            if (disposed) return;
            const reply = readReply(sent, result);
            const more = await transact((device, rows, delta) => integrate(device, rows, delta, sent, reply));
            if (more || queued) again = true;
          }
          if (view.error && !disposed) publish({ ...view, error: undefined });
        } catch (cause) {
          const error = cause instanceof Error ? cause.message : 'Unable to sync flights.';
          if (!disposed && error !== view.error) publish({ ...view, error });
        }
      } while (again && !disposed);
    } finally {
      running = undefined;
      // Empty replies, offline starts and failed requests still leave a usable local store.
      if (id && !disposed && !view.ready) publish({ ...view, ready: true });
    }
  }

  function sync() {
    if (disposed) return Promise.resolve();
    if (running) again = true;
    else running = drain();
    return running;
  }

  async function save(shown: View, flights: Flight[], remove: string[] = []) {
    if (!shown.ready) throw new Error('Flight storage is not ready.');
    const edits = new Map<string, Edit>();
    for (const input of flights) {
      const mine = syncedFlight.parse(input);
      if (edits.has(mine.id)) throw new Error('Duplicate flight in this edit.');
      edits.set(mine.id, { id: mine.id, mine });
    }
    for (const id of remove) {
      flightSchema.shape.id.parse(id);
      if (edits.has(id)) throw new Error('Duplicate flight in this edit.');
      edits.set(id, { id });
    }
    if (!edits.size) return;
    for (const flight of shown.flights) {
      const edit = edits.get(flight.id);
      if (edit) edit.base = flight;
    }
    await transact(async (device, rows, delta) => {
      const sending = new Set(device.batch?.edits.map((edit) => edit.id));
      await Promise.all(
        Array.from(edits.values(), async (edit) => {
          const current = await rows.get(edit.id);
          const next = stage(current, edit, sending.has(edit.id));
          if (current || next) delta.updates.set(edit.id, next);
        }),
      );
    });
    void sync();
  }

  async function resolve(shown: View, key: string, choice: 'mine' | 'server') {
    const conflict = shown.conflicts.find((item) => item.id === key);
    if (!conflict) throw new Error('This conflict has already been resolved.');
    await transact(async (_device, rows, delta) => {
      delta.updates.set(key, resolveEdit(await rows.get(key), conflict, choice));
    });
    void sync();
  }

  const replica: Replica = {
    snapshot: () => view,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose,
    sync,
    save,
    resolve,
  };
  return replica;
}

export function useFlights() {
  const [client] = useState(() => (active ??= createReplica()));
  const view = useSyncExternalStore(client.subscribe, client.snapshot);
  useEffect(() => {
    void client.sync();
  }, [client]);
  const save = useCallback(
    (flights: Flight[], remove?: string[]) => client.save(view, flights, remove),
    [client, view],
  );
  const resolve = useCallback(
    (id: string, choice: 'mine' | 'server') => client.resolve(view, id, choice),
    [client, view],
  );
  return { ...view, sync: client.sync, save, resolve };
}

export async function clearFlights(): Promise<void> {
  active?.dispose();
  if (clearing) return clearing;
  clearing = (async () => {
    const db = await database();
    const tx = db.transaction(stores, 'readwrite', { durability: 'strict' });
    const meta = tx.objectStore('meta');
    const device = await meta.get('device');
    await Promise.all([meta.clear(), tx.objectStore('flights').clear(), tx.done]);
    if (device && typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(dbName);
      channel.postMessage({ device: device.id, clear: true });
      channel.close();
    }
  })();
  try {
    await clearing;
  } finally {
    clearing = undefined;
  }
}
