import type { Database } from 'bun:sqlite';
import { z } from 'zod';
import { avatarSize, checkFrequency, defaults, flightSchema, settingsSchema, type Settings } from '../shared/model';
import type { Overview } from '../shared/http';
import { createStore } from './store';
import type { Providers } from './provider';
import { createMonitor } from './monitor';
import { createTracker } from './tracks';
import { profile, publicIdentity, publicTrip } from './profile';

const airport = z.string().regex(/^[A-Z0-9]{3,4}$/);
export const searchSchema = z.union([
  z.strictObject({ number: z.string().trim().regex(/^[A-Z0-9 ]{2,16}$/i), date: z.iso.date() }),
  z.strictObject({ from: airport, to: airport, date: z.iso.date() }),
]);
// Check uploaded and restored thumbnails once, not on every settings read.
const settingsInput = settingsSchema.extend({
  avatar: settingsSchema.shape.avatar.refine((value) => {
    if (!value) return true;
    const bytes = Buffer.from(value.slice(value.indexOf(',') + 1), 'base64');
    return new Bun.Image(bytes, { maxPixels: avatarSize ** 2 }).metadata().then(
      ({ format, width, height }) => format === 'jpeg' && width === avatarSize && height === avatarSize,
      () => false,
    );
  }, `Expected a ${avatarSize}x${avatarSize} JPEG avatar.`),
});
// Apply the legacy default when loading settings, never on an unrelated patch.
export const settingsPatch = settingsInput.extend({ checkFrequency }).partial().strict();
export const backupSchema = z.object({
  version: z.literal(1),
  flights: z.array(flightSchema),
  settings: settingsInput,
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
  const monitor = createMonitor(db, store, providers, () => settings, contact);
  const tracksEnabled = process.env.TRACKS_ENABLED?.trim().toLowerCase() !== 'false';
  // FlightAware is the sole live feed when configured. Archives don't need live reports.
  const liveReports = providers.name === 'FlightAware' ? undefined : monitor.reports;
  const tracker = createTracker(db, store, liveReports, tracksEnabled);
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
      return legs && {
        ...publicIdentity(name, settings),
        trips: [publicTrip(legs, monitor.reports(), 'link')],
        publicKey: legs.some((leg) => leg.outcome === 'planned') ? monitor.tripPush.publicKey || undefined : undefined,
      };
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
