import type { Database } from 'bun:sqlite';
import { z } from 'zod';
import type { Overview } from '../shared/http';
import { createOwner, type OwnerConfig } from './owner';
import { handlePattern } from '../shared/model';
import type { Providers } from './provider';
import { createRegional } from './provider/regional';
import { createSources } from './sources';
import { backupSchema, createActions, HandleConflict, searchSchema, settingsPatch, type Actions } from './actions';
import { tripLinkRequest } from './trip-links';
import { timing } from './monitor/plan';
import { registration, tripPushRequest, type createPush } from './monitor/push';
import { createStore, type Store } from './store';

const fail = (status: number, error: string) => Response.json({ error }, { status });
const tripViewRequest = tripPushRequest.pick({ token: true });
type TripRequest = z.infer<typeof tripViewRequest> | z.infer<typeof tripPushRequest>;

export function tripPushResponse(input: z.infer<typeof tripPushRequest>, store: Store, push: ReturnType<typeof createPush>['tripPush']) {
  const legs = store.links.read(input.token);
  if (!legs) return fail(404, 'This trip is not shared.');
  // The monitor allows up to a day of delay and six hours of recovery.
  const now = Date.now();
  let until = 0;
  for (const leg of legs) {
    if (leg.outcome === 'planned') until = Math.max(until, timing(leg, undefined, now).arrival + 30 * 3_600_000);
  }
  const subscribed = push.change(input, until);
  return subscribed === undefined ? fail(409, 'Trip alerts are unavailable.') : Response.json({ subscribed });
}

export interface Config extends OwnerConfig {
  contact?: string;
  secret?: string;
}

export function createApp(db: Database, config: Config, providers?: (account: string) => Providers) {
  const owner = createOwner(db, config);
  if (process.env.ODPT_KEY && !config.contact) throw new Error('Provide CONTACT_EMAIL for ODPT attribution.');
  const regional = createRegional(db);
  const appOrigin = config.origin;
  const accounts = new Map<string, Actions>();
  const legacy = db.query<{ id: string }, []>('SELECT id FROM accounts WHERE legacy=1 AND issuer IS NOT NULL').get()?.id;
  const profile = db.query<{ id: string }, [string]>('SELECT id FROM accounts WHERE handle=?');
  const trips = db.query<{ account: string }, [string]>('SELECT account FROM trip_links WHERE token=?');
  const hooks = db.query<{ account: string }, [string]>('SELECT account FROM monitor_hooks WHERE digest=?');

  function open(account: string) {
    let actions = accounts.get(account);
    if (!actions) {
      const store = createStore(db, account);
      const sources = createSources(db, store, regional, config.secret);
      if (account === legacy) sources.importLegacy();
      actions = createActions(db, store, sources, account === legacy, config.contact, providers?.(account));
      accounts.set(account, actions);
    }
    return actions;
  }
  if (legacy) open(legacy);

  async function handle(req: Request): Promise<Response> {
    const path = new URL(req.url).pathname;
    const origin = req.headers.get('origin');
    const hook = path.match(/^\/api\/webhook\/([\w-]{43})$/);
    if ((req.method === 'POST' || path === '/mcp') && !hook && origin && origin !== appOrigin)
      return fail(403, 'Use the configured app address.');
    if (path === '/mcp') {
      const account = owner.mcp.account(req);
      if (!account || !owner.allowed(account)) {
        return Response.json({ error: 'Use a Bearer token from Settings > MCP access.' }, {
          status: 401, headers: { 'WWW-Authenticate': 'Bearer realm="TakeOff"' },
        });
      }
      if (req.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
      const { handleMcp } = await import('./mcp');
      return handleMcp(req, open(account), appOrigin);
    }
    if (path === '/api/login' || path === '/api/profile') return fail(404, 'Not found.');
    const post = req.method === 'POST';
    const mcpToken = path === '/api/mcp/token';
    if (!post && req.method !== 'GET') return fail(405, 'Method not allowed.');
    if (!post && path.startsWith('/api/profile/')) {
      const handle = path.slice('/api/profile/'.length);
      const account = handlePattern.test(handle) && profile.get(handle);
      const view = account && open(account.id).publicProfile();
      return view ? Response.json(view) : fail(404, 'This page is not shared.');
    }
    if (!post && path === owner.oidc.callback) return owner.oidc.finish(req);
    const startOidc = post && path === '/api/oidc/start';
    const sharedTrip = post && (path === '/api/trip' || path === '/api/trip/push');
    const session = owner.session(req);
    // This is a precondition, not a selector. A stale tab must not apply its
    // writes to a new account after another tab replaces the cookie.
    const expected = req.headers.get('X-TakeOff-Account');
    if (!startOidc && !sharedTrip && !hook && (!session || ((post || expected !== null) && expected !== session.account)))
      return fail(401, 'Sign in to reconnect this device.');
    if (!post) {
      if (!session) return fail(401, 'Sign in first.');
      if (mcpToken) return owner.mcp.status(session.account, `${appOrigin}/mcp`);
      if (path === '/api/session') return Response.json({ account: session.account });
      const actions = open(session.account);
      if (path === '/api/overview') {
        const flights = actions.store.flights();
        return Response.json({
          ...actions.info(flights),
          reports: actions.monitor.reports(),
          tracks: actions.tracker.list(flights),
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
      path === '/api/restore' ? 256 : path.startsWith('/api/tracks/') ? 32 : startOidc || mcpToken || sharedTrip || path === '/api/source' ? 0.01 : 4;
    if (Number(req.headers.get('content-length')) > limit * 1024 * 1024) return fail(413, 'File too large.');
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return fail(400, 'Invalid JSON.');
    }
    if (sharedTrip) {
      const schema: z.ZodType<TripRequest> = path === '/api/trip/push' ? tripPushRequest : tripViewRequest;
      const input = schema.safeParse(body);
      if (!input.success) return fail(400, 'Invalid trip request.');
      const link = trips.get(input.data.token);
      if (!link) return fail(404, 'This trip is not shared.');
      const actions = open(link.account);
      if ('subscription' in input.data) return tripPushResponse(input.data, actions.store, actions.monitor.tripPush);
      const view = actions.sharedTrip(input.data.token);
      return view ? Response.json(view) : fail(404, 'This trip is not shared.');
    }
    if (hook) {
      const match = hooks.get(Bun.SHA256.hash(hook[1], 'hex'));
      if (match && owner.allowed(match.account) && await open(match.account).monitor.webhook(hook[1], body))
        return Response.json({ ok: true });
      return fail(404, 'Not found.');
    }
    if (startOidc) return owner.oidc.start((body as { returnTo?: unknown } | null)?.returnTo);
    if (!session) return fail(401, 'Sign in first.');
    const { account } = session;
    if (mcpToken) return owner.mcp.change(account, `${appOrigin}/mcp`, body);
    if (path === '/api/logout') return owner.logout(session.digest);
    const actions = open(account);
    const { store, monitor, tracker } = actions;
    if (path === '/api/trip-link') {
      const input = tripLinkRequest.safeParse(body);
      if (!input.success) return fail(400, 'Choose a trip and a link action.');
      const link = store.links.manage(appOrigin, input.data);
      return link ? Response.json(link) : fail(409, 'Sync this trip and make sure it isn’t hidden.');
    }
    if (path === '/api/source') return Response.json(await actions.changeSource(body));
    if (path === '/api/sync') {
      const reply = store.sync(body);
      monitor.confirmed(reply.rows);
      return Response.json(reply);
    }
    if (path === '/api/settings') {
      const patch = await settingsPatch.parseAsync(body);
      try {
        return Response.json(actions.updateSettings(patch));
      } catch (error) {
        if (error instanceof HandleConflict) return fail(409, error.message);
        throw error;
      }
    }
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
    } else if (path === '/api/push/status') {
      const { endpoint, keys } = registration.parse(body);
      const subscribed = !!db.query(`SELECT 1 FROM monitor_devices WHERE account=? AND endpoint=?
        AND auth=? AND p256dh=? AND (expires IS NULL OR expires>?)`).get(account, endpoint, keys.auth, keys.p256dh, Date.now());
      return Response.json({ subscribed });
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

  return {
    handle,
    tick() {
      for (const account of owner.active()) open(account).tick();
    },
  };
}
