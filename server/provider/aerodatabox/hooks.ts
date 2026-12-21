import type { Database } from 'bun:sqlite';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { Aero } from '.';
import { flightNumber } from '../../../shared/flight-number';

const minute = 60_000;
const envelope = z.object({
  subscription: z.object({
    id: z.string(),
    subject: z.object({ type: z.literal('FlightByNumber'), id: z.string() }),
  }),
  balance: z.object({ creditsRemaining: z.number() }).optional(),
});

type Hook = { number: string; remote: string; origin: string };

export function initHooks(db: Database) {
  db.exec(`CREATE TABLE IF NOT EXISTS monitor_hooks (
    account TEXT NOT NULL, number TEXT NOT NULL, remote TEXT NOT NULL, origin TEXT NOT NULL,
    digest TEXT UNIQUE, PRIMARY KEY (account, number)
  ) WITHOUT ROWID`);
}

export function createHooks(db: Database, aero: Aero, account: string, publicUrl?: string) {
  initHooks(db);
  const all = db.query<Hook, [string]>('SELECT number, remote, origin FROM monitor_hooks WHERE account = ?');
  const find = db.query<Hook, [string, string]>(
    'SELECT number, remote, origin FROM monitor_hooks WHERE account = ? AND digest = ?',
  );
  const save = db.query('INSERT INTO monitor_hooks VALUES (?, ?, ?, ?, ?)');
  const remove = db.query('DELETE FROM monitor_hooks WHERE account = ? AND number = ? AND remote = ?');
  const retryAfter = new Map<string, number>();
  let checkAt = 0;
  let balance: number | undefined;
  let creditFailure = false;
  let generation = 0;

  function authenticate(secret: string, input: unknown): string | undefined {
    if (!publicUrl || !/^[\w-]{43}$/.test(secret)) return;
    const hook = find.get(account, createHash('sha256').update(secret).digest('hex'));
    if (!hook || hook.origin !== publicUrl || !aero.usage().enabled) return;
    const parsed = envelope.safeParse(input);
    if (!parsed.success) return;
    const { subscription, balance: reported } = parsed.data;
    if (subscription.id !== hook.remote || flightNumber(subscription.subject.id) !== hook.number) return;
    if (reported) {
      balance = reported.creditsRemaining;
      if (balance <= 2) checkAt = 0;
    }
    return hook.number;
  }

  async function credits(reserve: number, now: number) {
    if (now < checkAt) return;
    // Normal deliveries also include the projected remaining balance. The
    // free balance endpoint still counts toward the marketplace request cap.
    checkAt = now + 6 * 60 * minute;
    const before = generation;
    try {
      balance = await aero.credits();
      creditFailure = false;
      if (balance > 2 || generation !== before) return;
      // Credits do not expire. Convert small batches only, after protecting
      // status checks for actual trips (a number also receives other days).
      const { limit, used } = aero.usage();
      const units = Math.min(12 - balance, limit - used - Math.max(2, reserve));
      if (units > 0) {
        await aero.refill(units);
        balance += units;
      }
    } catch {
      creditFailure = true;
      checkAt = now + 10 * minute;
    }
  }

  async function retire(hook: Hook) {
    await aero.unsubscribe(hook.remote);
    remove.run(account, hook.number, hook.remote);
  }

  async function reconcile(wanted: Set<string>, reserve: number, now: number) {
    const active = new Set<string>();
    if (!aero.usage().enabled) return active;
    const before = generation;
    const pending = new Set(wanted);
    for (const [number, retry] of retryAfter) if (now >= retry) retryAfter.delete(number);
    let budget = 2;
    let retiring = false;
    // Remove obsolete permanent subscriptions before funding new ones. Do
    // not lose the remote ID on failure, including across a backup restore.
    for (const hook of all.all(account)) {
      if (generation !== before) return active;
      pending.delete(hook.number);
      if (hook.origin === publicUrl && wanted.has(hook.number)) {
        active.add(hook.number);
        continue;
      }
      if (!budget || now < (retryAfter.get(hook.number) ?? 0)) {
        retiring = true;
        continue;
      }
      budget--;
      try {
        await retire(hook);
      } catch {
        retryAfter.set(hook.number, now + 10 * minute);
        retiring = true;
        continue;
      }
      retryAfter.delete(hook.number);
    }
    if (!publicUrl || generation !== before) return active;
    for (const number of pending) {
      if (generation !== before) return active;
      if (!budget) break;
      if (now < (retryAfter.get(number) ?? 0)) continue;
      budget--;
      const secret = randomBytes(32).toString('base64url');
      let remote: string;
      try {
        remote = await aero.subscribe(number, `${publicUrl}/api/webhook/${secret}`);
      } catch {
        retryAfter.set(number, now + 10 * minute);
        continue;
      }
      const valid = generation === before;
      save.run(
        account,
        number,
        remote,
        valid ? publicUrl : '',
        valid ? createHash('sha256').update(secret).digest('hex') : null,
      );
      if (!valid) return active;
      retryAfter.delete(number);
      checkAt = 0;
      active.add(number);
    }
    if (generation !== before) return active;
    if (active.size && !retiring) await credits(reserve, now);
    else if (!active.size) {
      balance = undefined;
      creditFailure = false;
    }
    if (creditFailure || !balance) active.clear();
    return active;
  }

  return {
    authenticate,
    reconcile,
    // Called after reconciliation has drained. Never discard a remote ID or
    // allow a key replacement until the old key has retired every alert.
    async retireAll() {
      if (!aero.usage().enabled) return;
      for (const hook of all.all(account)) await retire(hook);
    },
    get interrupted() {
      return creditFailure || balance === 0 || retryAfter.size > 0;
    },
    clear() {
      generation++;
      db.run("UPDATE monitor_hooks SET origin = '', digest = NULL WHERE account = ?", [account]);
      retryAfter.clear();
      creditFailure = false;
      balance = undefined;
      checkAt = 0;
    },
  };
}
