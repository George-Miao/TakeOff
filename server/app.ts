import type { Database } from 'bun:sqlite';
import { z } from 'zod';
import { defaults, flightSchema, settingsSchema, type Settings } from '../shared/model';
import type { Overview } from '../shared/http';
import { createOwner } from './owner';
import { createStore } from './store';
import { createProviders } from './provider';
import { createMonitor } from './monitor';
import { createTracker } from './tracks';
import { profile } from './profile';

const airport = z.string().regex(/^[A-Z0-9]{3,4}$/);
const searchSchema = z.union([
  z.object({
    number: z
      .string()
      .trim()
      .regex(/^[A-Z0-9 ]{2,16}$/i),
    date: z.iso.date(),
  }),
  z.object({ from: airport, to: airport, date: z.iso.date() }),
]);
const backupSchema = z.object({
  version: z.literal(1),
  flights: z.array(flightSchema),
  settings: settingsSchema,
  tracks: z.unknown(),
});
const fail = (status: number, error: string) => Response.json({ error }, { status });

export interface Config {
  password: string;
  origin?: string;
  name: string;
  contact?: string;
}

export function createApp(db: Database, config: Config, providers = createProviders(db, config.contact)) {
  const owner = createOwner(db, config.password, config.origin?.startsWith('https:') ?? false);
  db.run('CREATE TABLE IF NOT EXISTS preferences (id INTEGER PRIMARY KEY CHECK (id=1), value TEXT NOT NULL)');
  const saved = db.query<{ value: string }, []>('SELECT value FROM preferences').get();
  let settings = saved ? settingsSchema.parse(JSON.parse(saved.value)) : defaults;
  function persist(next: Settings) {
    db.run('INSERT OR REPLACE INTO preferences VALUES (1, ?)', [JSON.stringify(next)]);
    settings = next;
  }
  const store = createStore(db);
  const monitor = createMonitor(db, store, providers, () => settings);
  const tracksEnabled =
    providers.name !== 'FlightAware' && process.env.TRACKS_ENABLED?.trim().toLowerCase() !== 'false';
  const tracker = createTracker(db, store, monitor.reports, tracksEnabled);
  const restore = db.transaction((data: z.infer<typeof backupSchema>) => {
    store.replace(data.flights);
    tracker.restore(data.tracks);
    monitor.clear();
    // Restore never silently publishes a different person's trip history.
    persist({ ...data.settings, showTrips: false, showStats: false });
  });

  async function handle(req: Request, address = 'local'): Promise<Response> {
    const path = new URL(req.url).pathname;
    if (req.method === 'GET' && path === '/api/profile') {
      const view = profile(config.name, settings, store.flights(), monitor.reports());
      return view ? Response.json(view) : fail(404, 'This page is not shared.');
    }
    const hook = path.match(/^\/api\/webhook\/([^/]+)$/);
    const post = req.method === 'POST';
    if (!post && req.method !== 'GET') return fail(405, 'Method not allowed.');
    const session = owner.session(req);
    if (!session && !hook && path !== '/api/login') return fail(401, 'Sign in to reconnect this device.');
    if (!post) {
      if (path === '/api/overview') {
        return Response.json({
          name: config.name,
          contact: providers.name === 'AeroDataBox' ? config.contact : undefined,
          settings,
          health: monitor.health(),
          usage: {
            ...providers.primary.usage(),
            ...(providers.name === 'FlightAware'
              ? { provider: providers.name }
              : { provider: providers.name, ...providers.regional.usage() }),
          },
          reports: monitor.reports(),
          tracks: tracker.list(),
        } satisfies Overview);
      }
      if (path === '/api/backup') {
        return Response.json(
          { version: 1, settings, flights: store.flights(), tracks: tracker.backup() },
          {
            headers: {
              'Content-Disposition': `attachment; filename="TakeOff-${new Date().toISOString().slice(0, 10)}.json"`,
            },
          },
        );
      }
      return fail(404, 'Not found.');
    }
    const origin = req.headers.get('origin');
    if (!hook && origin && origin !== (config.origin ?? new URL(req.url).origin))
      return fail(403, 'Use the configured app address.');
    if (!req.headers.get('content-type')?.toLowerCase().startsWith('application/json'))
      return fail(415, 'Expected a JSON request.');
    const limit =
      path === '/api/restore' ? 256 : path.startsWith('/api/tracks/') ? 32 : path === '/api/login' ? 0.01 : 4;
    if (Number(req.headers.get('content-length')) > limit * 1024 * 1024) return fail(413, 'File too large.');
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return fail(400, 'Invalid JSON.');
    }
    if (hook)
      return (await monitor.webhook(hook[1], body)) ? Response.json({ ok: true }) : fail(404, 'Not found.');
    if (path === '/api/login') return owner.login((body as { password?: unknown } | null)?.password, address);
    if (!session) return fail(401, 'Sign in first.');
    if (path === '/api/logout') return owner.logout(session);
    if (path === '/api/sync') {
      const reply = store.sync(body);
      monitor.confirmed(reply.rows);
      return Response.json(reply);
    }
    if (path === '/api/settings') {
      // Changing an alert on a stale device must not re-enable public sharing.
      const next = { ...settings, ...settingsSchema.partial().strict().parse(body) };
      persist(next);
      return Response.json(next);
    }
    if (path === '/api/restore') {
      const data = backupSchema.parse(body);
      if (new Set(data.flights.map((f) => f.id)).size !== data.flights.length)
        return fail(400, 'Backup contains duplicate IDs.');
      restore(data);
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

  function tick() {
    void monitor.tick().catch(() => console.error('Monitoring cycle failed.'));
    if (tracksEnabled) {
      void tracker.tick().catch(() => console.error('Track update failed.'));
    }
  }
  return { handle, tick };
}
