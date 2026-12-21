import type { Database } from 'bun:sqlite';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';

const change = z.strictObject({
  action: z.enum(['issue', 'revoke']),
  expected: z.iso.datetime().nullable(),
});

export function createMcpToken(db: Database) {
  const current = db.query<{ issuedAt: string }, [string]>('SELECT issuedAt FROM mcp_token WHERE account=?');
  const byDigest = db.query<{ account: string }, [NodeJS.TypedArray]>('SELECT account FROM mcp_token WHERE digest=?');

  // Don't let a stale Settings tab replace a token issued on another device.
  const update = db.transaction((account: string, url: string, { action, expected }: z.infer<typeof change>) => {
    const previous = current.get(account)?.issuedAt ?? null;
    if (previous !== expected) {
      return Response.json({ error: 'The MCP token changed. Review it and try again.' }, { status: 409 });
    }
    if (action === 'revoke') {
      db.run('DELETE FROM mcp_token WHERE account=?', [account]);
      return Response.json({ url, issuedAt: null });
    }
    const token = `takeoff_${randomBytes(32).toString('base64url')}`;
    const issuedAt = new Date(Math.max(Date.now(), previous ? Date.parse(previous) + 1 : 0)).toISOString();
    db.run('INSERT OR REPLACE INTO mcp_token VALUES (?, ?, ?)', [account, Bun.SHA256.hash(token), issuedAt]);
    return Response.json({ url, issuedAt, token });
  });

  return {
    status(account: string, url: string) {
      return Response.json({ url, issuedAt: current.get(account)?.issuedAt ?? null });
    },
    change(account: string, url: string, input: unknown) {
      const parsed = change.safeParse(input);
      if (!parsed.success) return Response.json({ error: 'Invalid MCP token request.' }, { status: 400 });
      return update.immediate(account, url, parsed.data);
    },
    account(req: Request) {
      const token = req.headers.get('authorization')?.match(/^Bearer +(takeoff_[\w-]{43})$/i)?.[1];
      return token ? byDigest.get(Bun.SHA256.hash(token))?.account : undefined;
    },
  };
}
