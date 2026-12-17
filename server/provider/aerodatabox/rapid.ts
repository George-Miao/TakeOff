import type { Database } from 'bun:sqlite';

const host = 'aerodatabox.p.rapidapi.com';
const hour = 3_600_000;

export interface Connection {
  key?: string;
  limit: number;
  now(): number;
  sleep(ms: number): Promise<void>;
  send(url: string, init: RequestInit): Promise<Response>;
}

export function environment(): Connection {
  return {
    key: process.env.AERODATABOX_KEY?.trim(),
    limit: Number(process.env.AERODATABOX_UNITS ?? 400),
    now: Date.now,
    sleep: Bun.sleep,
    send: fetch,
  };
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

function failure(status: number) {
  switch (status) {
    case 401:
    case 403:
      return 'RapidAPI rejected the AeroDataBox key or subscription.';
    case 402:
    case 429:
      return 'AeroDataBox quota or rate limit reached on RapidAPI.';
    case 400:
      return 'AeroDataBox rejected the request. Check the input and your plan limits.';
    case 451:
      return 'AeroDataBox cannot provide this information for legal reasons.';
    default:
      return `AeroDataBox request failed (HTTP ${status}).`;
  }
}

export function createRapid(db: Database, connection: Connection) {
  const { key, limit } = connection;
  if (!Number.isSafeInteger(limit) || limit < 0) {
    throw new Error('AERODATABOX_UNITS must be a nonnegative integer.');
  }
  // https://aerodatabox.com/pricing#compare. Both dated lookup and FIDS are Tier 2.
  // Free endpoints still count against RapidAPI request limits. Never opt into overage.
  const basic = limit <= 400;
  const maxRefill = limit >= 500_000 ? 60_000 : limit >= 50_000 ? 6_000 : basic ? 40 : 600;
  const reserve = Math.min(100, Math.floor(limit / 10) * 2);
  db.run('CREATE TABLE IF NOT EXISTS aero_requests (at INTEGER PRIMARY KEY, units INTEGER NOT NULL)');
  const totals = db.query<{ used: number; calls: number }, [number]>(
    'SELECT coalesce(sum(units), 0) AS used, count(*) AS calls FROM aero_requests WHERE at >= ?',
  );
  const recent = db.query<{ calls: number }, [number]>('SELECT count(*) AS calls FROM aero_requests WHERE at > ?');
  const last = db.query<{ at: number }, []>('SELECT at FROM aero_requests ORDER BY at DESC LIMIT 1');
  const record = db.query('INSERT INTO aero_requests (at, units) VALUES (?, ?)');
  const prune = db.query('DELETE FROM aero_requests WHERE at < ?');

  function usage() {
    return { enabled: !!key, used: totals.get(monthStart(connection.now()))!.used, limit };
  }

  // Preflight the remaining pages before starting a route search, but only charge
  // requests actually dispatched. A timeout cannot establish that a call was free.
  const charge = db.transaction(({ units, priority, pages = 1 }: Charge) => {
    const now = connection.now();
    const start = monthStart(now);
    const { used, calls } = totals.get(start)!;
    if (calls + pages > (basic ? 1_600 : 20_000)) throw new Error('AeroDataBox monthly request limit reached.');
    if (basic && recent.get(now - hour)!.calls + pages > 1_000)
      throw new Error('AeroDataBox hourly request limit reached.');
    if (units) {
      const needed = used + pages * units;
      if (needed > limit)
        throw new Error(`AeroDataBox monthly budget unavailable: ${used} of ${limit} units used.`);
      const keep = priority === 'live' ? 0 : priority === 'refill' ? 2 : reserve;
      if (needed > limit - keep)
        throw new Error(`AeroDataBox reserves the last ${keep} units for upcoming flights.`);
    }
    const previous = last.get();
    if (previous) {
      const wait = previous.at + (basic ? 1_050 : 550) - now;
      if (wait > 0) return wait;
    }
    prune.run(start - hour);
    record.run(now, units);
    return 0;
  });

  let turn = Promise.resolve();
  async function request(
    path: string,
    cost: Charge,
    method: 'GET' | 'POST' | 'DELETE' = 'GET',
    body?: object,
  ): Promise<unknown> {
    if (!key) throw new Error('AeroDataBox is not configured. Set AERODATABOX_KEY on the server.');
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
      let wait: number;
      while ((wait = charge.immediate(cost)) > 0) await connection.sleep(wait);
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
          throw new Error('AeroDataBox is unreachable or timed out.');
        });
      if (response.status === 204) return undefined;
      if (!response.ok || method === 'DELETE') {
        await response.body?.cancel();
        if (method === 'DELETE' && (response.ok || response.status === 404)) return undefined;
        throw new Error(failure(response.status));
      }
      return await response.json().catch(() => {
        throw new Error('AeroDataBox returned unreadable data.');
      });
    } finally {
      release();
    }
  }
  return { usage, request };
}
