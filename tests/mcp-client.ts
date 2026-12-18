import type { Database } from 'bun:sqlite';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { z } from 'zod';
import { createApp } from '../server/app';
import type { Providers } from '../server/provider';

export const origin = 'https://test.invalid';
export const config = { origin, name: 'Owner', password: 'isolated test password' };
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
  const { handle } = createApp(db, config, providers);
  const login = await handle(request('/api/login', { password: config.password }));
  const cookie = login.headers.get('set-cookie')!.split(';')[0];
  const owner = (path: string, data?: unknown) => handle(request(path, data, { cookie }));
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
