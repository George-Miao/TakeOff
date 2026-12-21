import type { Database } from 'bun:sqlite';
import { monthlyUnits } from '../../../shared/status-checks';
import { budgetUnavailable, requestFailure } from '../errors';

const host = 'aerodatabox.p.rapidapi.com';
const hour = 3_600_000;

export interface Connection {
  key?: string;
  limit: number;
  now(): number;
  sleep(ms: number): Promise<void>;
  send(url: string, init: RequestInit): Promise<Response>;
}

export function initAeroRequests(db: Database) {
  db.run(`CREATE TABLE IF NOT EXISTS aero_requests (
    account TEXT NOT NULL, at INTEGER NOT NULL, units INTEGER NOT NULL, PRIMARY KEY (account, at)
  )`);
}

interface Charge {
  units: number;
  priority?: 'live' | 'refill';
  pages?: number;
}

function monthStart(now: number) {
  const date = new Date(now);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
}

export function createRapid(db: Database, connection: Connection, account: string) {
  const { key, limit } = connection;
  if (!Number.isSafeInteger(limit) || limit < 0) {
    throw new Error('AeroDataBox monthly limit must be a nonnegative integer.');
  }
  // https://aerodatabox.com/pricing#compare. Both dated lookup and FIDS are Tier 2.
  // Free endpoints still count against RapidAPI request limits. Never opt into overage.
  const basic = limit <= monthlyUnits.AeroDataBox;
  const maxRefill = limit >= 500_000 ? 60_000 : limit >= 50_000 ? 6_000 : basic ? 40 : 600;
  const reserve = Math.min(100, Math.floor(limit / 10) * 2);
  initAeroRequests(db);
  const totals = db.query<{ used: number; calls: number }, [string, number]>(
    'SELECT coalesce(sum(units), 0) AS used, count(*) AS calls FROM aero_requests WHERE account = ? AND at >= ?',
  );
  const recent = db.query<{ calls: number }, [string, number]>(
    'SELECT count(*) AS calls FROM aero_requests WHERE account = ? AND at > ?',
  );
  const last = db.query<{ at: number }, [string]>(
    'SELECT at FROM aero_requests WHERE account = ? ORDER BY at DESC LIMIT 1',
  );
  const record = db.query('INSERT INTO aero_requests (account, at, units) VALUES (?, ?, ?)');
  const prune = db.query('DELETE FROM aero_requests WHERE account = ? AND at < ?');
  let stopped = false;

  function usage() {
    return { enabled: !!key, used: totals.get(account, monthStart(connection.now()))!.used, limit };
  }

  // Preflight the remaining pages before starting a route search, but only charge
  // requests actually dispatched. A timeout cannot establish that a call was free.
  const charge = db.transaction(({ units, priority, pages = 1 }: Charge) => {
    const now = connection.now();
    const start = monthStart(now);
    const { used, calls } = totals.get(account, start)!;
    if (calls + pages > (basic ? 1_600 : 20_000)) throw new Error('Monthly request limit reached.');
    if (basic && recent.get(account, now - hour)!.calls + pages > 1_000)
      throw new Error('Hourly request limit reached.');
    if (units) {
      const needed = used + pages * units;
      if (needed > limit) throw new Error(budgetUnavailable(used, limit));
      const keep = priority === 'live' ? 0 : priority === 'refill' ? 2 : reserve;
      if (needed > limit - keep)
        throw new Error(`TakeOff reserves the last ${keep} units for upcoming flights.`);
    }
    const previous = last.get(account);
    if (previous) {
      const wait = previous.at + (basic ? 1_050 : 550) - now;
      if (wait > 0) return wait;
    }
    prune.run(account, start - hour);
    record.run(account, now, units);
    return 0;
  });

  let turn = Promise.resolve();
  async function request(
    path: string,
    cost: Charge,
    method: 'GET' | 'POST' | 'DELETE' = 'GET',
    body?: object,
  ): Promise<unknown> {
    if (!key) throw new Error('Flight search is not configured. See Settings for setup.');
    if (
      cost.priority === 'refill' &&
      (!Number.isInteger(cost.units) || cost.units < 1 || cost.units > maxRefill)
    ) {
      throw new Error(`Refill between 1 and ${maxRefill} AeroDataBox alert credits at a time.`);
    }
    const previous = turn;
    const { promise, resolve: release } = Promise.withResolvers<void>();
    turn = promise;
    await previous;
    try {
      for (;;) {
        // Retire old alert subscriptions, but never dispatch queued work with a revoked key.
        if (stopped && method !== 'DELETE') throw new Error('Flight source changed.');
        const wait = charge.immediate(cost);
        if (!wait) break;
        await connection.sleep(wait);
      }
      const response = await connection
        .send(`https://${host}${path}`, {
          method,
          headers: {
            'X-RapidAPI-Host': host,
            'X-RapidAPI-Key': key,
            Accept: 'application/json',
            ...(body && { 'Content-Type': 'application/json' }),
          },
          body: body && JSON.stringify(body),
          redirect: 'error',
          signal: AbortSignal.timeout(15_000),
        })
        .catch(() => {
          throw new Error('Flight search is unreachable or timed out.');
        });
      if (response.status === 204) return undefined;
      if (!response.ok || method === 'DELETE') {
        await response.body?.cancel();
        if (method === 'DELETE' && (response.ok || response.status === 404)) return undefined;
        throw new Error(requestFailure(response.status));
      }
      return await response.json().catch(() => {
        throw new Error('Flight search returned unreadable data.');
      });
    } finally {
      release();
    }
  }
  return { usage, request, stop: () => { stopped = true; } };
}
