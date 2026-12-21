import type { Database } from 'bun:sqlite';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { z } from 'zod';
import { createApp } from '../server/app';
import { accountFor } from '../server/accounts';
import type { Providers } from '../server/provider';

export const origin = 'https://test.invalid';
export const config = {
  origin, oidc: { issuer: 'https://login.invalid', clientId: 'takeoff', clientSecret: 'test-only' },
};

// HTTP tests start with an authenticated session. Playwright runs the actual OIDC exchange.
export function device(db: Database, subject = 'Owner', issuer = config.oidc.issuer) {
  const account = accountFor(db, { issuer, subject });
  const token = crypto.randomUUID();
  db.run('INSERT INTO devices VALUES (?, ?, ?)', [account, Bun.SHA256.hash(token, 'hex'), Date.now() + 86_400_000]);
  return { cookie: `take_off_owner=${token}`, 'X-TakeOff-Account': account };
}
export const tokenPath = '/api/mcp/token';
export const issue = { action: 'issue', expected: null };

export function request(path: string, data?: unknown, headers?: Record<string, string>) {
  return new Request('http://internal.invalid' + path, {
    method: data === undefined ? 'GET' : 'POST',
    headers: { origin, 'content-type': 'application/json', ...headers },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
}

export async function setup(db: Database, providers?: Providers) {
  const { handle } = createApp(db, config, providers && (() => providers));
  const headers = device(db);
  const { cookie } = headers;
  const owner = (path: string, data?: unknown) => handle(request(path, data, headers));
  const { issuedAt, token } = z.object({ issuedAt: z.iso.datetime(), token: z.string() }).parse(
    await (await owner(tokenPath, issue)).json(),
  );
  return { handle, owner, cookie, issuedAt, token };
}

export async function mcpClient(handle: (request: Request) => Promise<Response>, token: string) {
  const client = new Client({ name: 'takeoff-test', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL('https://test.invalid/mcp'), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
    fetch: (url, init) => handle(new Request(url, init)),
  }));
  return client;
}
