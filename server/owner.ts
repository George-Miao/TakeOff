import type { Database } from 'bun:sqlite';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { LoginMethods } from '../shared/http';
import { createOidc, type OidcConfig } from './oidc';
import { createMcpToken } from './mcp/token';

const sessionDays = 90;
const cookieName = 'take_off_owner';

export interface OwnerConfig {
  password?: string;
  origin?: string;
  oidc?: OidcConfig;
}

export function createOwner(db: Database, { password = '', origin, oidc }: OwnerConfig) {
  if (!password && !oidc) throw new Error('Set OWNER_PASSWORD or configure OpenID Connect.');
  if (password && password.length < 12) throw new Error('Set OWNER_PASSWORD to at least 12 characters.');
  const openid = oidc && createOidc(oidc, origin, issue);
  const mcp = createMcpToken(db);
  // Changing either sign-in method revokes old devices. Keep existing password-only sessions on upgrade.
  const identity = oidc ? JSON.stringify([password, oidc.issuer, oidc.clientId, oidc.clientSecret, oidc.sub]) : password;
  db.run('CREATE TABLE IF NOT EXISTS devices (digest TEXT PRIMARY KEY, expires INTEGER NOT NULL)');
  db.run('CREATE TABLE IF NOT EXISTS owner (id INTEGER PRIMARY KEY CHECK (id = 1), password_hash TEXT NOT NULL)');
  const row = db.query<{ password_hash: string }, []>('SELECT password_hash FROM owner').get();
  if (!row || !Bun.password.verifySync(identity, row.password_hash)) {
    const hash = Bun.password.hashSync(identity);
    db.transaction(() => {
      db.run('DELETE FROM devices');
      mcp.revoke();
      db.run('INSERT OR REPLACE INTO owner VALUES (1, ?)', [hash]);
    })();
  }
  const expected = password ? Bun.SHA256.hash(password) : undefined;
  const sessions = db.query<{ expires: number }, [string]>('SELECT expires FROM devices WHERE digest=?');
  const attrs = `Path=/; SameSite=Strict; HttpOnly${origin?.startsWith('https:') ? '; Secure' : ''}`;
  const failures = new Map<string, { count: number; until: number }>();

  function issue(headers: Headers) {
    const now = Date.now();
    const token = randomBytes(32).toString('base64url');
    const lifetime = sessionDays * 86400;
    db.run('DELETE FROM devices WHERE expires <= ?', [now]);
    db.run('INSERT INTO devices VALUES (?, ?)', [Bun.SHA256.hash(token, 'hex'), now + lifetime * 1000]);
    headers.append('Set-Cookie', `${cookieName}=${token}; Max-Age=${lifetime}; ${attrs}`);
  }

  return {
    oidc: openid,
    mcp,
    methods: { password: !!expected, oidc: !!openid } satisfies LoginMethods,
    session(req: Request): string | undefined {
      const token = new Bun.CookieMap(req.headers.get('cookie') ?? '').get(cookieName);
      if (!token) return;
      const digest = Bun.SHA256.hash(token, 'hex');
      const record = sessions.get(digest);
      if (record && record.expires > Date.now()) return digest;
    },
    login(input: unknown, address: string): Response {
      if (!expected) return Response.json({ error: 'Password sign-in is disabled.' }, { status: 403 });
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
      const headers = new Headers();
      issue(headers);
      return Response.json({ ok: true }, { headers });
    },
    logout(digest: string): Response {
      db.run('DELETE FROM devices WHERE digest=?', [digest]);
      return Response.json({ ok: true }, { headers: { 'Set-Cookie': `${cookieName}=; Max-Age=0; ${attrs}` } });
    },
  };
}
