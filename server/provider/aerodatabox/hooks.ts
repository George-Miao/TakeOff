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

export function createHooks(db: Database, aero: Aero, publicUrl?: string) {
  db.exec(`CREATE TABLE IF NOT EXISTS monitor_hooks (
    number TEXT PRIMARY KEY, remote TEXT NOT NULL, origin TEXT NOT NULL, digest TEXT UNIQUE
  )`);
  const all = db.query<Hook, []>('SELECT number, remote, origin FROM monitor_hooks');
  const find = db.query<Hook, [string]>('SELECT number, remote, origin FROM monitor_hooks WHERE digest = ?');
  const save = db.query('INSERT INTO monitor_hooks (number, remote, origin, digest) VALUES (?, ?, ?, ?)');
  const remove = db.query('DELETE FROM monitor_hooks WHERE remote = ?');
  const retryAfter = new Map<string, number>();
  let checkAt = 0;
  let balance: number | undefined;
  let creditFailure = false;
  let generation = 0;

  function authenticate(secret: string, input: unknown): string | undefined {
    if (!publicUrl || !/^[\w-]{43}$/.test(secret)) return;
    const hook = find.get(createHash('sha256').update(secret).digest('hex'));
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
    for (const hook of all.all()) {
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
        await aero.unsubscribe(hook.remote);
      } catch {
        retryAfter.set(hook.number, now + 10 * minute);
        retiring = true;
        continue;
      }
      remove.run(hook.remote);
      retryAfter.delete(hook.number);
    }
    if (!publicUrl || generation !== before) return active;
    for (const number of pending) {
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
    get interrupted() {
      return creditFailure || balance === 0 || retryAfter.size > 0;
    },
    clear() {
      generation++;
      db.run("UPDATE monitor_hooks SET origin = '', digest = NULL");
      retryAfter.clear();
      creditFailure = false;
      balance = undefined;
      checkAt = 0;
    },
  };
}
