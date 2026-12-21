import { FetchInterceptor } from '@mswjs/interceptors/fetch';
import { getResponse, http, HttpResponse, type RequestHandler } from 'msw';
import type { SourceChange } from '@shared/http';
import { start } from '@shared/journeys';
import { paths, tripRoute } from '@shared/navigation';
import { settingsSchema, type Match, type Search, type Settings } from '@shared/model';
import { profile } from '../server/profile';
import { flight, id, now, report, tracks } from './fixtures';
import { session } from './store';

export const failure = (error: string, status = 503) => HttpResponse.json({ error }, { status });
const ok = () => HttpResponse.json({ ok: true });

export function publicView() {
  const { data, flights } = session;
  return profile(data.name, data.settings, flights, data.reports, now);
}

function tripLinkHandler() {
  const links = new Map<string, string>();
  const counts = new Map<string, number>();
  return http.post('/api/trip-link', async ({ request }) => {
    const { action, ids } = await request.json() as { action: string; ids: string[] };
    const trip = ids.sort().join(',');
    if (action === 'create' && !links.has(trip)) {
      const legs = session.flights.filter((leg) => ids.includes(leg.id)).sort((a, b) => start(a) - start(b));
      if (legs.length !== ids.length) return failure('Sync this trip and make sure it isn’t hidden.', 409);
      const route = tripRoute(legs);
      const issued = (counts.get(route) ?? 0) + 1;
      counts.set(route, issued);
      const suffix = crypto.randomUUID().slice(-8);
      links.set(trip, `https://takeoff.example.test${paths.trip}/${route}${issued === 1 ? '' : `-${issued}`}-${suffix}`);
    }
    if (action === 'revoke') links.delete(trip);
    return HttpResponse.json({ url: links.get(trip) ?? null });
  });
}

function tripPushHandler() {
  const subscriptions = new Map<string, boolean>();
  return http.post('/api/trip/push', async ({ request }) => {
    const { token, action } = await request.json() as { token: string; action: string };
    if (action !== 'status') subscriptions.set(token, action === 'subscribe');
    return HttpResponse.json({ subscribed: subscriptions.get(token) ?? session.scenario.push === 'subscribed' });
  });
}

function mcpHandlers() {
  const url = 'https://takeoff.example.test/mcp';
  let issuedAt: string | null = null;
  let generation = 0;
  return [
    http.get('/api/mcp/token', () => HttpResponse.json({ url, issuedAt })),
    http.post('/api/mcp/token', async ({ request }) => {
      const { action, expected } = await request.json() as { action: string; expected: string | null };
      if (expected !== issuedAt) return failure('MCP access changed. Check the current status and try again.', 409);
      if (action === 'revoke') {
        issuedAt = null;
        return HttpResponse.json({ url, issuedAt });
      }
      issuedAt = new Date(now + generation++).toISOString();
      return HttpResponse.json({ url, issuedAt, token: `storybook_example_only_not_a_real_mcp_token_${generation}` });
    }),
  ];
}

const defaults = [
  http.post('/api/oidc/start', () => failure('Cannot reach the identity provider.')),
  http.post('/api/logout', ok),
  http.get('/api/session', () => session.cached ? HttpResponse.json({ account: session.data.account }) : failure('Sign in first.', 401)),
  http.get('/api/overview', () => {
    if (!session.cached) return failure('Sign in to reconnect this device.', 401);
    if (session.scenario.sync === 'failed') return failure('Could not retrieve the latest flight updates.');
    return HttpResponse.json(session.data);
  }),
  http.get('/api/profile/:handle', () => {
    const view = publicView();
    return view ? HttpResponse.json(view) : failure('Not shared.', 404);
  }),
  http.post('/api/settings', async ({ request }) => {
    const changes = await request.json() as Partial<Settings>;
    const settings = { ...session.data.settings, ...settingsSchema.partial().parse(changes) };
    session.data = { ...session.data, settings };
    return HttpResponse.json(settings);
  }),
  http.post('/api/source', async ({ request }) => {
    const { provider, limit, match, checkFrequency } = await request.json() as SourceChange;
    const { sources } = session.data;
    const choice = provider === 'None' ? undefined : sources.providers[provider];
    const matched = match && choice ? choice.affected : 0;
    const used = (choice?.used ?? 0) + matched * (provider === 'FlightAware' ? 1 : 2);
    const usage = { enabled: provider !== 'None', used, limit: limit ?? choice?.limit ?? 0 };
    session.data = {
      ...session.data, reports: {},
      settings: checkFrequency ? { ...session.data.settings, checkFrequency } : session.data.settings,
      usage: provider === 'FlightAware' ? { ...usage, provider } : { ...usage, provider, china: false, chinaCalls: 0, japan: false },
      sources: choice ? { ...sources, providers: {
        ...sources.providers, [provider]: { ...choice, used, limit: usage.limit, affected: choice.affected - matched },
      } } : sources,
    };
    return HttpResponse.json({ matched, missing: 0, ambiguous: 0, failed: 0 });
  }),
  http.post('/api/push/status', () => HttpResponse.json({ subscribed: session.subscribed })),
  http.post('/api/push', () => { session.subscribed = true; return ok(); }),
  http.post('/api/unsubscribe', () => { session.subscribed = false; return ok(); }),
  http.post('/api/search', async ({ request }) => {
    const query = await request.json() as Search;
    const match = flight({ id: id(501), source: 'flightaware', ...query });
    return HttpResponse.json([{ flight: match, report: report({ gate: '14' }) }] satisfies Match[]);
  }),
  http.post('/api/refresh', async ({ request }) => {
    const { id } = await request.json() as { id: string };
    const { data } = session;
    if (data.usage.provider === 'None') return failure('Choose a source first.', 400);
    const update = report({ source: data.usage.provider, gate: '22', terminal: '8' });
    session.data = { ...data, reports: { ...data.reports, [id]: [update] }, usage: { ...data.usage, used: data.usage.used + 1 } };
    return ok();
  }),
  http.post('/api/tracks/:id', async ({ params, request }) => {
    const { action } = await request.json() as { action: string };
    const result = action === 'skip' ? tracks.missing : action === 'retry' ? tracks.queued : tracks.ready;
    session.data = { ...session.data, tracks: { ...session.data.tracks, [String(params.id)]: result } };
    return ok();
  }),
  http.get('/api/backup', () => HttpResponse.json({ version: 1, settings: session.data.settings, flights: session.flights, tracks: [] })),
  http.post('/api/restore', () => failure('This backup is not compatible with this logbook.', 400)),
  http.all('/api/*', () => failure('Unknown mock endpoint.', 404)),
];

// Keep interception in the preview frame. A suspended service worker loses its active clients.
export function mockNetwork(overrides?: RequestHandler[] | Record<string, RequestHandler>) {
  const handlers = [...Object.values(overrides ?? {}), tripLinkHandler(), tripPushHandler(), ...mcpHandlers(), ...defaults];
  const interceptor = new FetchInterceptor();
  interceptor.on('request', async ({ request, controller }) => {
    const response = await getResponse(handlers, request);
    if (response) controller.respondWith(response);
  });
  interceptor.apply();
  return () => interceptor.dispose();
}
