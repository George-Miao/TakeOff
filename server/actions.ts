import type { Database } from 'bun:sqlite';
import { z } from 'zod';
import { defaults, flightSchema, settingsSchema, type Settings } from '../shared/model';
import type { Overview } from '../shared/http';
import { createStore } from './store';
import type { Providers } from './provider';
import { createMonitor } from './monitor';
import { createTracker } from './tracks';
import { profile, publicTrip } from './profile';

const airport = z.string().regex(/^[A-Z0-9]{3,4}$/);
export const searchSchema = z.union([
  z.strictObject({ number: z.string().trim().regex(/^[A-Z0-9 ]{2,16}$/i), date: z.iso.date() }),
  z.strictObject({ from: airport, to: airport, date: z.iso.date() }),
]);
export const settingsPatch = settingsSchema.partial().strict();
export const backupSchema = z.object({
  version: z.literal(1),
  flights: z.array(flightSchema),
  settings: settingsSchema,
  tracks: z.unknown(),
}).refine(({ flights }) => new Set(flights.map((f) => f.id)).size === flights.length, 'Backup contains duplicate IDs.');

export function createActions(db: Database, providers: Providers, name: string, contact?: string) {
  db.run('CREATE TABLE IF NOT EXISTS preferences (id INTEGER PRIMARY KEY CHECK (id=1), value TEXT NOT NULL)');
  const saved = db.query<{ value: string }, []>('SELECT value FROM preferences').get();
  let settings = saved ? settingsSchema.parse(JSON.parse(saved.value)) : defaults;
  function persist(next: Settings) {
    db.run('INSERT OR REPLACE INTO preferences VALUES (1, ?)', [JSON.stringify(next)]);
    settings = next;
    return settings;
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

  return {
    store,
    monitor,
    tracker,
    restore,
    backup() {
      const flights = store.flights();
      return { version: 1, settings, flights, tracks: tracker.backup(flights) };
    },
    get settings() {
      return settings;
    },
    publicProfile() {
      return profile(name, settings, store.flights(), monitor.reports());
    },
    sharedTrip(token: string) {
      const legs = store.links.read(token);
      return legs && publicTrip(legs, monitor.reports(), 'link');
    },
    info(): Omit<Overview, 'reports' | 'tracks'> {
      return {
        name,
        contact: providers.name === 'AeroDataBox' ? contact : undefined,
        settings,
        health: monitor.health(),
        usage: {
          ...providers.primary.usage(),
          ...(providers.name === 'FlightAware'
            ? { provider: providers.name }
            : { provider: providers.name, ...providers.regional.usage() }),
        },
      };
    },
    updateSettings(patch: Partial<Settings>) {
      // Changing an alert on a stale device must not re-enable public sharing.
      return persist({ ...settings, ...patch });
    },
    tick() {
      void monitor.tick().catch(() => console.error('Monitoring cycle failed.'));
      if (tracksEnabled) {
        void tracker.tick().catch(() => console.error('Track update failed.'));
      }
    },
  };
}

export type Actions = ReturnType<typeof createActions>;
