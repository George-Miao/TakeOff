import { Database } from 'bun:sqlite';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import { createApp } from './app';
import { readOidc } from './oidc';
import { isOwnerPage, pageRoutes, publicPages } from '../shared/navigation';

const development = Bun.argv.includes('--dev');
const {
  DATA_DIR = 'data',
  PORT = '3000',
  HOST = '0.0.0.0',
  PUBLIC_URL,
  OWNER_PASSWORD,
  PROFILE_NAME,
  CONTACT_EMAIL,
} = process.env;
const oidc = readOidc(process.env);
const url = PUBLIC_URL ? URL.parse(PUBLIC_URL) : null;
if (PUBLIC_URL && (!url || url.pathname !== '/' || url.username || url.password || url.search || url.hash || url.protocol !== 'https:'))
  throw new Error('PUBLIC_URL must be the HTTPS origin, for example https://flights.example.org');
if (process.env.NODE_ENV === 'production' && !PUBLIC_URL) throw new Error('Production requires PUBLIC_URL.');
if (CONTACT_EMAIL) z.email().parse(CONTACT_EMAIL);
mkdirSync(DATA_DIR, { recursive: true });
let password = OWNER_PASSWORD;
if (development && !password && !oidc) {
  const file = `${DATA_DIR}/owner-password`;
  if (!existsSync(file)) writeFileSync(file, crypto.randomUUID(), { flag: 'wx', mode: 0o600 });
  password = readFileSync(file, 'utf8').trimEnd();
  console.log(`Local owner password file: ${file}`);
}
const db = new Database(`${DATA_DIR}/TakeOff.sqlite`, { create: true, strict: true });
db.run('PRAGMA journal_mode=WAL');
db.run('PRAGMA foreign_keys=ON');
const assets = new Set(readdirSync('dist').map((name) => `/${name}`));
// The production image contains dist, not the HTML source or its client imports.
const page = development ? (await import('../public/index.html')).default : undefined;
const server = Bun.serve({
  development,
  routes: page && Object.fromEntries(pageRoutes.map((path) => [path, page])),
  hostname: HOST,
  port: Number(PORT),
  maxRequestBodySize: 256 * 1024 * 1024,
  idleTimeout: 90,
  async fetch(req, server): Promise<Response> {
    const path = new URL(req.url).pathname;
    const profile = publicPages.includes(path);
    const resource = isOwnerPage(path) || profile ? '/index.html' : path;
    let res: Response;
    if (path.startsWith('/api/') || path === '/mcp') {
      try {
        res = await app.handle(req, server.requestIP(req)?.address);
      } catch (err) {
        if (err instanceof z.ZodError) {
          const issue = err.issues[0];
          res = Response.json(
            { error: `Invalid ${issue.path.join('.') || 'data'}: ${issue.message}` },
            { status: 400 },
          );
        } else {
          const ownerRequest = path !== '/mcp' && !path.startsWith('/api/webhook/') && !path.startsWith('/api/oidc/') &&
            path !== '/api/profile' && path !== '/api/trip';
          const detail =
            ownerRequest && err instanceof Error && !('code' in err) ? err.message : 'Request failed.';
          res = Response.json({ error: detail }, { status: 400 });
        }
      }
      res.headers.set('Cache-Control', 'no-store');
    } else if ((req.method === 'GET' || req.method === 'HEAD') && assets.has(resource)) {
      const file = Bun.file(`dist${resource}`);
      if (development && resource === '/sw.js') {
        res = new Response(`self.development = true;\n${await file.text()}`, {
          headers: { 'Content-Type': 'text/javascript' },
        });
      } else {
        res = new Response(file);
      }
      res.headers.set(
        'Cache-Control',
        profile
          ? 'no-store'
          : /-[\w]+\.(js|css)$/.test(path)
            ? 'public,max-age=31536000,immutable'
            : 'no-cache',
      );
      if (resource === '/manifest.webmanifest') res.headers.set('Content-Type', 'application/manifest+json');
    } else if ((req.method === 'GET' || req.method === 'HEAD') && req.headers.get('accept')?.includes('text/html')) {
      res = new Response(Bun.file('dist/index.html'), { status: 404, headers: { 'Cache-Control': 'no-store' } });
    } else res = new Response('Not found', { status: 404 });
    res.headers.set('X-Robots-Tag', 'noindex, nofollow');
    res.headers.set('X-Content-Type-Options', 'nosniff');
    res.headers.set('Referrer-Policy', path.startsWith('/api/oidc/') ? 'no-referrer' : 'strict-origin-when-cross-origin');
    res.headers.set(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    );
    return res;
  },
});
// A wildcard bind address isn't a browser origin. Keep local OIDC callbacks on loopback.
const address = development && HOST === '0.0.0.0' ? `http://127.0.0.1:${server.port}` : server.url.origin;
const app = createApp(db, {
  password,
  oidc,
  origin: url?.origin ?? (oidc ? address : undefined),
  name: PROFILE_NAME || 'My travels',
  contact: CONTACT_EMAIL || undefined,
});
console.log(`TakeOff listening on ${address}`);
app.tick();
setInterval(app.tick, 60_000);
