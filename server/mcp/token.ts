import type { Database } from 'bun:sqlite';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

const change = z.strictObject({
  action: z.enum(['issue', 'revoke']),
  expected: z.iso.datetime().nullable(),
});

type Token = { digest: Uint8Array; issuedAt: string };

export function createMcpToken(db: Database) {
  db.run(`CREATE TABLE IF NOT EXISTS mcp_token (
    id INTEGER PRIMARY KEY CHECK (id = 1), digest BLOB NOT NULL, issuedAt TEXT NOT NULL
  )`);
  const current = db.query<Token, []>('SELECT digest, issuedAt FROM mcp_token');
  const revoke = () => db.run('DELETE FROM mcp_token');

  // Don't let a stale Settings tab replace a token issued on another device.
  const update = db.transaction((url: string, { action, expected }: z.infer<typeof change>) => {
    const previous = current.get()?.issuedAt ?? null;
    if (previous !== expected) {
      return Response.json({ error: 'The MCP token changed. Review it and try again.' }, { status: 409 });
    }
    if (action === 'revoke') {
      revoke();
      return Response.json({ url, issuedAt: null });
    }
    const token = `takeoff_${randomBytes(32).toString('base64url')}`;
    const issuedAt = new Date(Math.max(Date.now(), previous ? Date.parse(previous) + 1 : 0)).toISOString();
    db.run('INSERT OR REPLACE INTO mcp_token VALUES (1, ?, ?)', [Bun.SHA256.hash(token), issuedAt]);
    return Response.json({ url, issuedAt, token });
  });

  return {
    revoke,
    status(url: string) {
      return Response.json({ url, issuedAt: current.get()?.issuedAt ?? null });
    },
    change(url: string, input: unknown) {
      const parsed = change.safeParse(input);
      if (!parsed.success) return Response.json({ error: 'Invalid MCP token request.' }, { status: 400 });
      return update.immediate(url, parsed.data);
    },
    authorized(req: Request) {
      const token = req.headers.get('authorization')?.match(/^Bearer +(takeoff_[\w-]{43})$/i)?.[1];
      if (!token) return false;
      const saved = current.get();
      return !!saved && timingSafeEqual(saved.digest, Bun.SHA256.hash(token));
    },
  };
}
