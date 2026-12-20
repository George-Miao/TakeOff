import type { Database } from 'bun:sqlite';
import { z } from 'zod';
import type { Overview } from '../shared/http';
import { createOwner, type OwnerConfig } from './owner';
import { createProviders } from './provider';
import { backupSchema, createActions, searchSchema, settingsPatch } from './actions';
import { tripLinkRequest } from './trip-links';
import { timing } from './monitor/plan';
import { tripPushRequest, type createPush } from './monitor/push';
import type { Store } from './store';

const fail = (status: number, error: string) => Response.json({ error }, { status });

export function tripPushResponse(body: unknown, store: Store, push: ReturnType<typeof createPush>['tripPush']) {
  const input = tripPushRequest.safeParse(body);
  if (!input.success) return fail(400, 'Invalid notification request.');
  const legs = store.links.read(input.data.token);
  if (!legs) return fail(404, 'This trip is not shared.');
  // The monitor allows up to a day of delay and six hours of recovery.
  const now = Date.now();
  let until = 0;
  for (const leg of legs) {
    if (leg.outcome === 'planned') until = Math.max(until, timing(leg, undefined, now).arrival + 30 * 3_600_000);
  }
  const subscribed = push.change(input.data, until);
  return subscribed === undefined ? fail(409, 'Trip alerts are unavailable.') : Response.json({ subscribed });
}

export interface Config extends OwnerConfig {
  name: string;
  contact?: string;
}

export function createApp(db: Database, config: Config, providers = createProviders(db, config.contact)) {
  const owner = createOwner(db, config);
  const actions = createActions(db, providers, config.name, config.contact);
  const { store, monitor, tracker } = actions;

  async function handle(req: Request, address = 'local'): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;
    const origin = req.headers.get('origin');
    const appOrigin = config.origin ?? url.origin;
    const hook = path.match(/^\/api\/webhook\/([^/]+)$/);
    if ((req.method === 'POST' || path === '/mcp') && !hook && origin && origin !== appOrigin)
      return fail(403, 'Use the configured app address.');
    if (path === '/mcp') {
      // No device cookies, password fallback or reusable MCP sessions.
      if (!owner.mcp.authorized(req)) {
        return Response.json({ error: 'Use a Bearer token from Settings > MCP access.' }, {
          status: 401, headers: { 'WWW-Authenticate': 'Bearer realm="TakeOff"' },
        });
      }
      if (req.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
      const { handleMcp } = await import('./mcp');
      return handleMcp(req, actions, appOrigin);
    }
    if (req.method === 'GET' && path === '/api/profile') {
      const view = actions.publicProfile();
      return view ? Response.json(view) : fail(404, 'This page is not shared.');
    }
    const post = req.method === 'POST';
    const mcpToken = path === '/api/mcp/token';
    if (!post && req.method !== 'GET') return fail(405, 'Method not allowed.');
    const login = path === '/api/login';
    if (!post && login) return Response.json(owner.methods);
    if (!post && owner.oidc && path === owner.oidc.callback) return owner.oidc.finish(req);
    const startOidc = post && path === '/api/oidc/start';
    const sharedTrip = post && (path === '/api/trip' || path === '/api/trip/push');
    const session = owner.session(req);
    if (!session && !hook && !login && !startOidc && !sharedTrip) return fail(401, 'Sign in to reconnect this device.');
    if (!post) {
      if (mcpToken) return owner.mcp.status(`${appOrigin}/mcp`);
      if (path === '/api/overview') {
        return Response.json({
          ...actions.info(),
          reports: monitor.reports(),
          tracks: tracker.list(),
        } satisfies Overview);
      }
      if (path === '/api/backup') {
        return Response.json(
          actions.backup(),
          {
            headers: {
              'Content-Disposition': `attachment; filename="TakeOff-${new Date().toISOString().slice(0, 10)}.json"`,
            },
          },
        );
      }
      return fail(404, 'Not found.');
    }
    if (!req.headers.get('content-type')?.toLowerCase().startsWith('application/json'))
      return fail(415, 'Expected a JSON request.');
    const limit =
      path === '/api/restore' ? 256 : path.startsWith('/api/tracks/') ? 32 : login || startOidc || mcpToken || sharedTrip ? 0.01 : 4;
    if (Number(req.headers.get('content-length')) > limit * 1024 * 1024) return fail(413, 'File too large.');
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return fail(400, 'Invalid JSON.');
    }
    if (sharedTrip) {
      if (path === '/api/trip/push') return tripPushResponse(body, store, monitor.tripPush);
      const input = z.strictObject({ token: z.string() }).safeParse(body);
      const view = input.success && actions.sharedTrip(input.data.token);
      return view ? Response.json(view) : fail(404, 'This trip is not shared.');
    }
    if (hook)
      return (await monitor.webhook(hook[1], body)) ? Response.json({ ok: true }) : fail(404, 'Not found.');
    if (login) return owner.login((body as { password?: unknown } | null)?.password, address);
    if (startOidc) {
      if (!owner.oidc) return fail(404, 'OpenID Connect is disabled.');
      return owner.oidc.start((body as { returnTo?: unknown } | null)?.returnTo);
    }
    if (!session) return fail(401, 'Sign in first.');
    if (mcpToken) return owner.mcp.change(`${appOrigin}/mcp`, body);
    if (path === '/api/trip-link') {
      const input = tripLinkRequest.safeParse(body);
      if (!input.success) return fail(400, 'Choose a trip and a link action.');
      const link = store.links.manage(appOrigin, input.data);
      return link ? Response.json(link) : fail(409, 'Sync this trip and make sure it isn’t hidden.');
    }
    if (path === '/api/logout') return owner.logout(session);
    if (path === '/api/sync') {
      const reply = store.sync(body);
      monitor.confirmed(reply.rows);
      return Response.json(reply);
    }
    if (path === '/api/settings') return Response.json(actions.updateSettings(await settingsPatch.parseAsync(body)));
    if (path === '/api/restore') {
      const data = await backupSchema.safeParseAsync(body);
      if (!data.success) return fail(400, data.error.issues[0].message);
      actions.restore(data.data);
    } else if (path === '/api/search') {
      return Response.json(await monitor.search(searchSchema.parse(body)));
    } else if (path === '/api/refresh') {
      const flight = store.flight(z.object({ id: z.uuid() }).parse(body).id);
      if (!flight) return fail(404, 'Sync this flight before refreshing.');
      await monitor.refresh(flight);
    } else if (path === '/api/push') {
      monitor.subscribe(body);
    } else if (path === '/api/unsubscribe') {
      monitor.unsubscribe(z.object({ endpoint: z.string().url() }).parse(body).endpoint);
    } else if (path.startsWith('/api/tracks/')) {
      const id = z.uuid().parse(path.slice('/api/tracks/'.length));
      if (!store.flight(id)) return fail(404, 'Sync this flight first.');
      await tracker.change(id, body);
    } else return fail(404, 'Not found.');
    return Response.json({ ok: true });
  }

  return { handle, tick: actions.tick };
}
