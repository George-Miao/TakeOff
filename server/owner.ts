import type { Database } from 'bun:sqlite';
import { randomBytes, timingSafeEqual } from 'node:crypto';

const sessionDays = 90;
const cookieName = 'take_off_owner';

export function createOwner(db: Database, password: string, secure: boolean) {
  if (password.length < 12) throw new Error('Set OWNER_PASSWORD to at least 12 characters.');
  db.run('CREATE TABLE IF NOT EXISTS devices (digest TEXT PRIMARY KEY, expires INTEGER NOT NULL)');
  db.run('CREATE TABLE IF NOT EXISTS owner (id INTEGER PRIMARY KEY CHECK (id = 1), password_hash TEXT NOT NULL)');
  const row = db.query<{ password_hash: string }, []>('SELECT password_hash FROM owner').get();
  if (!row || !Bun.password.verifySync(password, row.password_hash)) {
    const hash = Bun.password.hashSync(password);
    db.transaction(() => {
      db.run('DELETE FROM devices');
      db.run('INSERT OR REPLACE INTO owner VALUES (1, ?)', [hash]);
    })();
  }
  const expected = Bun.SHA256.hash(password);
  const sessions = db.query<{ expires: number }, [string]>('SELECT expires FROM devices WHERE digest=?');
  const attrs = `Path=/; SameSite=Strict; HttpOnly${secure ? '; Secure' : ''}`;
  const failures = new Map<string, { count: number; until: number }>();
  return {
    session(req: Request): string | undefined {
      const entry = req.headers
        .get('cookie')
        ?.split(';')
        .map((c) => c.trim())
        .find((c) => c.startsWith(cookieName + '='));
      if (!entry) return;
      const digest = Bun.SHA256.hash(entry.slice(cookieName.length + 1), 'hex');
      const record = sessions.get(digest);
      if (record && record.expires > Date.now()) return digest;
    },
    login(input: unknown, address: string): Response {
      const now = Date.now();
      for (const [ip, state] of failures) if (state.until <= now) failures.delete(ip);
      const failed = failures.get(address) ?? { count: 0, until: now + 60_000 };
      if (failed.count >= 10)
        return Response.json({ error: 'Wait one minute before trying again.' }, { status: 429 });
      if (typeof input !== 'string' || !timingSafeEqual(expected, Bun.SHA256.hash(input))) {
        failed.count++;
        failures.set(address, failed);
        return Response.json({ error: 'Incorrect owner password.' }, { status: 401 });
      }
      failures.delete(address);
      const token = randomBytes(32).toString('base64url');
      const lifetime = sessionDays * 86400;
      db.run('DELETE FROM devices WHERE expires <= ?', [now]);
      db.run('INSERT INTO devices VALUES (?, ?)', [Bun.SHA256.hash(token, 'hex'), now + lifetime * 1000]);
      return Response.json(
        { ok: true },
        { headers: { 'Set-Cookie': `${cookieName}=${token}; Max-Age=${lifetime}; ${attrs}` } },
      );
    },
    logout(digest: string): Response {
      db.run('DELETE FROM devices WHERE digest=?', [digest]);
      return Response.json({ ok: true }, { headers: { 'Set-Cookie': `${cookieName}=; Max-Age=0; ${attrs}` } });
    },
  };
}
