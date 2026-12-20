import { Database } from 'bun:sqlite';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import { createApp } from './app';
import { createMockApp } from './dev';
import { readOidc } from './oidc';
import { renderPage } from './metadata';
import { isOwnerPage, paths, publicPage, publicPages } from '../shared/navigation';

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
const url = !development && PUBLIC_URL ? URL.parse(PUBLIC_URL) : null;
if (!development && PUBLIC_URL && (!url || url.pathname !== '/' || url.username || url.password || url.search || url.hash || url.protocol !== 'https:'))
  throw new Error('PUBLIC_URL must be the HTTPS origin, for example https://flights.example.org');
if (process.env.NODE_ENV === 'production' && !PUBLIC_URL) throw new Error('Production requires PUBLIC_URL.');
function liveApp() {
  if (CONTACT_EMAIL) z.email().parse(CONTACT_EMAIL);
  const oidc = readOidc(process.env);
  mkdirSync(DATA_DIR, { recursive: true });
  const db = new Database(`${DATA_DIR}/TakeOff.sqlite`, { create: true, strict: true });
  db.run('PRAGMA journal_mode=WAL');
  db.run('PRAGMA foreign_keys=ON');
  const app = createApp(db, {
    password: OWNER_PASSWORD,
    oidc,
    origin: url?.origin ?? (oidc ? address : undefined),
    name: PROFILE_NAME?.trim() ?? '',
    contact: CONTACT_EMAIL || undefined,
  });
  app.tick();
  setInterval(app.tick, 60_000);
  return app;
}
const assets = new Set(readdirSync('dist').map((name) => `/${name}`));
const policy = "default-src 'self'; img-src 'self' data:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
// Ask Bun for the current HMR bundle only in development. Production only needs dist.
const routes = development ? { '/_dev.html': (await import('../public/index.html')).default } : undefined;
const server = Bun.serve({
  development,
  routes,
  hostname: HOST,
  port: Number(PORT),
  maxRequestBodySize: 256 * 1024 * 1024,
  idleTimeout: 90,
  async fetch(req, server): Promise<Response> {
    const path = new URL(req.url).pathname;
    const page = publicPage(path);
    const document = isOwnerPage(path) || !!page;
    const resource = document ? '/index.html' : path === '/favicon.ico' ? '/icon-32.png' : path;
    let csp = policy;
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
      if (development && document) {
        // The offline worker must keep the built /index.html, not references to transient HMR chunks.
        const bundle = await fetch(`${address}/_dev.html`);
        if (!bundle.ok) return bundle;
        const nonce = crypto.randomUUID();
        csp += `; script-src 'self' 'nonce-${nonce}'`;
        const shell = previewShell(await bundle.text()).replaceAll('<script>', `<script nonce="${nonce}">`);
        res = documentResponse(renderPage(shell, origin, page ?? '/'));
      } else if (resource === '/index.html') {
        res = documentResponse(page ? documents.get(page)! : home);
      } else if (development && resource === '/sw.js') {
        res = new Response(`self.development = true;\n${await Bun.file('dist/sw.js').text()}`, {
          headers: { 'Content-Type': 'text/javascript' },
        });
      } else {
        res = new Response(Bun.file(`dist${resource}`));
      }
      res.headers.set(
        'Cache-Control',
        page
          ? 'no-store'
          : /-[\w]+\.(js|css)$/.test(path)
            ? 'public,max-age=31536000,immutable'
            : 'no-cache',
      );
      if (resource === '/manifest.webmanifest') res.headers.set('Content-Type', 'application/manifest+json');
    } else if ((req.method === 'GET' || req.method === 'HEAD') && req.headers.get('accept')?.includes('text/html')) {
      res = documentResponse(home, 404);
      res.headers.set('Cache-Control', 'no-store');
    } else res = new Response('Not found', { status: 404 });
    res.headers.set('X-Robots-Tag', 'noindex, nofollow');
    res.headers.set('X-Content-Type-Options', 'nosniff');
    res.headers.set('Referrer-Policy', page === paths.trip || path.startsWith('/api/oidc/') ? 'no-referrer' : 'strict-origin-when-cross-origin');
    res.headers.set('Content-Security-Policy', csp);
    return res;
  },
});
// A wildcard bind address isn't a browser origin. Keep local OIDC callbacks on loopback.
const address = development && HOST === '0.0.0.0' ? `http://127.0.0.1:${server.port}` : server.url.origin;
const origin = url?.origin ?? address;
function previewShell(html: string) {
  return development ? html.replace('<html ', '<html data-mock ') : html;
}
const shell = previewShell(readFileSync('dist/index.html', 'utf8'));
const home = renderPage(shell, origin, '/');
const documents = new Map(publicPages.map((path) => [path, renderPage(shell, origin, path)]));

function documentResponse(html: string, status = 200) {
  return new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

const app = development ? createMockApp() : liveApp();
console.log(`TakeOff listening on ${address}`);
