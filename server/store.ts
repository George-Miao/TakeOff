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
import { createTripLinks, initLinks } from './trip-links';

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

export function initStore(db: Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS flights (
      account TEXT NOT NULL, version INTEGER NOT NULL, id TEXT NOT NULL, body TEXT,
      PRIMARY KEY (account, version), UNIQUE (account, id)
    );
    CREATE TABLE IF NOT EXISTS flight_generation (
      account TEXT PRIMARY KEY, generation TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS flight_receipts (
      account TEXT NOT NULL, device TEXT NOT NULL, sequence INTEGER NOT NULL,
      digest TEXT NOT NULL, accepted TEXT NOT NULL, PRIMARY KEY (account, device)
    );
  `);
  initLinks(db);
}

export function createStore(db: Database, account: string) {
  db.run('PRAGMA foreign_keys=ON');
  initStore(db);
  db.run('INSERT OR IGNORE INTO flight_generation VALUES (?, ?)', [account, crypto.randomUUID()]);
  const generation = db.query<{ generation: string }, [string]>('SELECT generation FROM flight_generation WHERE account=?');
  const list = db.query<{ body: string }, [string]>('SELECT body FROM flights WHERE account=? AND body IS NOT NULL');
  const one = db.query<{ body: string }, [string, string]>('SELECT body FROM flights WHERE account=? AND id=? AND body IS NOT NULL');
  const page = db.query<Change, [string, number]>(
    `SELECT version, id, body FROM flights WHERE account=? AND version > ? ORDER BY version LIMIT ${maxPage + 1}`,
  );
  // Tombstones retain the per-account high-water mark until a restore changes the generation.
  const put = db.query(`
    INSERT OR REPLACE INTO flights (account, version, id, body)
    VALUES (?1, (SELECT coalesce(max(version), 0) + 1 FROM flights WHERE account=?1), ?2, ?3)
  `);
  const insert = db.query('INSERT INTO flights VALUES (?, ?, ?, ?)');
  const receipt = db.query<Receipt, [string, string]>(
    'SELECT sequence, digest, accepted FROM flight_receipts WHERE account=? AND device=?',
  );
  const remember = db.query('INSERT OR REPLACE INTO flight_receipts VALUES (?, ?, ?, ?, ?)');

  function flights(): Flight[] {
    const result: Flight[] = [];
    for (const row of list.iterate(account)) result.push(JSON.parse(row.body));
    return result;
  }

  function flight(id: string): Flight | undefined {
    const row = one.get(account, id);
    return row ? JSON.parse(row.body) : undefined;
  }

  const links = createTripLinks(db, account, flight);
  function write(id: string, before?: Flight, after?: Flight) {
    links.changing(before, after);
    put.run(account, id, after ? JSON.stringify(after) : null);
  }

  const setOutcome = db.transaction((id: string, outcome: Flight['outcome']) => {
    // Observation requests can finish after a manual decision or deletion.
    const current = flight(id);
    if (current?.outcome !== 'planned' || outcome === 'planned') return;
    current.outcome = flightSchema.shape.outcome.parse(outcome);
    put.run(account, id, JSON.stringify(current));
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
    const epoch = generation.get(account)!.generation;
    const reset = request.generation !== epoch;
    const rows = new Map<string, Remote>();
    let cursor = reset ? 0 : request.cursor;
    let accepted: boolean[] = [];
    const batch = request.batch;
    if (batch && !reset) {
      // Only one durable outbox per device. The most recent receipt suffices:
      // older sequences cannot write again, even after another user edit or
      // deletion. Replays return current rows, not stale private snapshots.
      const last = receipt.get(account, batch.device);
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
      if (!replay) remember.run(account, batch.device, batch.sequence, digest, JSON.stringify(accepted));
    }

    // Include every write result even when it falls beyond this page. Never
    // advance past an undelivered update: later pages may repeat an ID.
    let bytes = 0;
    let more = false;
    for (const row of page.iterate(account, cursor)) {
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
    db.run('DELETE FROM flights WHERE account=?', [account]);
    db.run('DELETE FROM flight_receipts WHERE account=?', [account]);
    db.run('UPDATE flight_generation SET generation=? WHERE account=?', [crypto.randomUUID(), account]);
    let version = 0;
    for (const item of items) {
      const data = syncedFlight.parse(item);
      insert.run(account, ++version, data.id, JSON.stringify(data));
    }
  });

  return { account, flights, flight, links, save: save.immediate, setOutcome: setOutcome.immediate, sync, replace: replace.immediate };
}

export type Store = ReturnType<typeof createStore>;
