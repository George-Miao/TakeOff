import type { Database } from 'bun:sqlite';
import { randomBytes } from 'node:crypto';
import { accountFor, admitted, enforceAdmission, migrate } from './accounts';
import { createOidc, type OidcConfig } from './oidc';
import { createMcpToken } from './mcp/token';

const lifetime = 90 * 86400;
const cookieName = 'take_off_owner';

export interface OwnerConfig {
  origin: string;
  oidc?: OidcConfig;
  password?: string; // Legacy fingerprint verification only.
  name?: string;
}

export function createOwner(db: Database, config: OwnerConfig) {
  migrate(db, config);
  const { oidc, origin } = config;
  if (!oidc) throw new Error('Set OIDC_ISSUER, OIDC_CLIENT_ID and OIDC_CLIENT_SECRET. Password sign-in is no longer supported.');
  const attrs = `Path=/; SameSite=Strict; HttpOnly${origin.startsWith('https:') ? '; Secure' : ''}`;
  const openid = createOidc(oidc, origin, (headers, subject) => {
    const account = accountFor(db, { issuer: oidc.issuer, subject });
    const now = Date.now();
    const token = randomBytes(32).toString('base64url');
    db.run('DELETE FROM devices WHERE expires <= ?', [now]);
    db.run('INSERT INTO devices VALUES (?, ?, ?)', [account, Bun.SHA256.hash(token, 'hex'), now + lifetime * 1000]);
    headers.append('Set-Cookie', `${cookieName}=${token}; Max-Age=${lifetime}; ${attrs}`);
  });
  enforceAdmission(db, oidc);
  const sessions = db.query<{ account: string }, [string, number]>('SELECT account FROM devices WHERE digest=? AND expires>?');
  const users = db.query<{ id: string; issuer: string; subject: string }, []>('SELECT id, issuer, subject FROM accounts WHERE issuer IS NOT NULL');
  const identity = db.query<{ issuer: string; subject: string }, [string]>('SELECT issuer, subject FROM accounts WHERE id=? AND issuer IS NOT NULL');
  const allowed = (id: string) => {
    const user = identity.get(id);
    return !!user && admitted(oidc, user.issuer, user.subject);
  };

  return {
    oidc: openid,
    mcp: createMcpToken(db),
    allowed,
    *active() {
      for (const { id, issuer, subject } of users.iterate()) if (admitted(oidc, issuer, subject)) yield id;
    },
    session(req: Request) {
      const token = new Bun.CookieMap(req.headers.get('cookie') ?? '').get(cookieName);
      if (!token) return;
      const digest = Bun.SHA256.hash(token, 'hex');
      const record = sessions.get(digest, Date.now());
      if (record && allowed(record.account)) return { account: record.account, digest };
    },
    logout(digest: string) {
      db.run('DELETE FROM devices WHERE digest=?', [digest]);
      return Response.json({ ok: true }, { headers: { 'Set-Cookie': `${cookieName}=; Max-Age=0; ${attrs}` } });
    },
  };
}
