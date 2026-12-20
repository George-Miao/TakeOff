import type { Database } from 'bun:sqlite';
import { flightSchema, type Flight } from '../shared/model';
import {
  editsSchema,
  maxBytes,
  maxPage,
  mergeFlight,
  requestSchema,
  sameFlight,
  syncedFlight,
  type Edit,
  type Remote,
  type SyncRequest,
  type SyncResponse,
} from '../shared/sync';
import { createTripLinks } from './trip-links';

interface Change {
  version: number;
  id: string;
  body: string | null;
}
interface Receipt {
  sequence: number;
  digest: string;
  accepted: string;
}

export function createStore(db: Database) {
  db.run('PRAGMA foreign_keys=ON');
  // A replacement gets a fresh version, retaining only the latest content or
  // an ID-only tombstone. Clients can resume at any cursor, even after years.
  db.run(`CREATE TABLE IF NOT EXISTS flights (
    version INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, body TEXT
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS flight_generation (
    singleton INTEGER PRIMARY KEY CHECK(singleton = 1), generation TEXT NOT NULL
  )`);
  db.run('INSERT OR IGNORE INTO flight_generation VALUES (1, ?)', [crypto.randomUUID()]);
  db.run(`CREATE TABLE IF NOT EXISTS flight_receipts (
    device TEXT PRIMARY KEY, sequence INTEGER NOT NULL, digest TEXT NOT NULL, accepted TEXT NOT NULL
  )`);

  const generation = db.query<{ generation: string }, []>('SELECT generation FROM flight_generation');
  const list = db.query<{ body: string }, []>('SELECT body FROM flights WHERE body IS NOT NULL');
  const one = db.query<{ body: string }, [string]>('SELECT body FROM flights WHERE id = ? AND body IS NOT NULL');
  const page = db.query<Change, [number]>(
    `SELECT version, id, body FROM flights WHERE version > ? ORDER BY version LIMIT ${maxPage + 1}`,
  );
  const put = db.query<unknown, [string, string | null]>(
    'INSERT OR REPLACE INTO flights (id, body) VALUES (?, ?)',
  );
  const insert = db.query<unknown, [string, string]>('INSERT INTO flights (id, body) VALUES (?, ?)');
  const receipt = db.query<Receipt, [string]>(
    'SELECT sequence, digest, accepted FROM flight_receipts WHERE device = ?',
  );
  const remember = db.query<unknown, [string, number, string, string]>(
    'INSERT OR REPLACE INTO flight_receipts VALUES (?, ?, ?, ?)',
  );

  function flights(): Flight[] {
    const result: Flight[] = [];
    for (const row of list.iterate()) result.push(JSON.parse(row.body));
    return result;
  }

  function flight(id: string): Flight | undefined {
    const row = one.get(id);
    return row ? JSON.parse(row.body) : undefined;
  }

  const links = createTripLinks(db, flight);
  function write(id: string, before?: Flight, after?: Flight) {
    links.changing(before, after);
    put.run(id, after ? JSON.stringify(after) : null);
  }

  const setOutcome = db.transaction((id: string, outcome: Flight['outcome']) => {
    // Observation requests can finish after a manual decision or deletion.
    const current = flight(id);
    if (current?.outcome !== 'planned' || outcome === 'planned') return;
    current.outcome = flightSchema.shape.outcome.parse(outcome);
    put.run(id, JSON.stringify(current));
  });

  // Direct owner edits share the device change log, but have no outbox or receipt.
  // A trip or import is one decision: stale legs must roll the whole change back.
  const save = db.transaction((edits: Edit[]): Remote[] => {
    const rows: Remote[] = [];
    for (const { id, base, mine } of editsSchema.parse(edits)) {
      if (!sameFlight(base, flight(id))) throw new Error('Flight changed. Read the current record before saving.');
      if (!sameFlight(base, mine)) write(id, base, mine);
      rows.push({ id, flight: mine });
    }
    return rows;
  });

  const exchange = db.transaction((request: SyncRequest, digest: string): SyncResponse => {
    const epoch = generation.get()!.generation;
    const reset = request.generation !== epoch;
    const rows = new Map<string, Remote>();
    let cursor = reset ? 0 : request.cursor;
    let accepted: boolean[] = [];
    const batch = request.batch;
    if (batch && !reset) {
      // Only one durable outbox per device. The most recent receipt suffices:
      // older sequences cannot write again, even after another user edit or
      // deletion. Replays return current rows, not stale private snapshots.
      const last = receipt.get(batch.device);
      const replay = last?.sequence === batch.sequence;
      if (replay) {
        if (last.digest !== digest) throw new Error('Conflicting sync batch');
        accepted = JSON.parse(last.accepted);
      } else if (batch.sequence !== (last?.sequence ?? 0) + 1) {
        throw new Error('Out-of-order sync batch');
      }
      for (const edit of batch.edits) {
        let current = flight(edit.id);
        if (!replay) {
          const merged = mergeFlight(edit.base, edit.mine, current);
          const ok = !merged.fields.length;
          accepted.push(ok);
          if (ok && !sameFlight(current, merged.mine)) {
            write(edit.id, current, merged.mine);
            current = merged.mine;
          }
        }
        rows.set(edit.id, { id: edit.id, flight: current });
      }
      if (!replay) remember.run(batch.device, batch.sequence, digest, JSON.stringify(accepted));
    }

    // Include every write result even when it falls beyond this page. Never
    // advance past an undelivered update: later pages may repeat an ID.
    let bytes = 0;
    let more = false;
    for (const row of page.iterate(cursor)) {
      if (!rows.has(row.id)) {
        bytes += 80 + (row.body ? Buffer.byteLength(row.body) : 0);
        if (rows.size >= maxPage || bytes > maxBytes) {
          more = true;
          break;
        }
        rows.set(row.id, { id: row.id, flight: row.body ? JSON.parse(row.body) : undefined });
      }
      cursor = row.version;
    }
    return { generation: epoch, cursor, more, accepted, rows: Array.from(rows.values()) };
  });

  function sync(input: unknown): SyncResponse {
    const request = requestSchema.parse(input);
    if (!request.batch) return exchange(request, '');
    const content = JSON.stringify(request.batch);
    if (Buffer.byteLength(content) > maxBytes) throw new Error('Sync batch too large');
    const digest = new Bun.CryptoHasher('sha256').update(content).digest('hex');
    return exchange.immediate(request, digest);
  }

  const replace = db.transaction((items: Flight[]) => {
    links.clear();
    db.run('DELETE FROM flights');
    db.run('DELETE FROM flight_receipts');
    db.run('UPDATE flight_generation SET generation = ?', [crypto.randomUUID()]);
    for (const item of items) {
      const data = syncedFlight.parse(item);
      insert.run(data.id, JSON.stringify(data));
    }
  });

  return { flights, flight, links, save: save.immediate, setOutcome: setOutcome.immediate, sync, replace: replace.immediate };
}

export type Store = ReturnType<typeof createStore>;
