import type { Database } from 'bun:sqlite';
import { z } from 'zod';
import { avatarSize, checkFrequency, defaults, flightSchema, settingsSchema, type Settings } from '../shared/model';
import type { Overview } from '../shared/http';
import type { Store } from './store';
import type { createSources } from './sources';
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
  settings: settingsInput.omit({ handle: true }),
  tracks: z.unknown(),
}).refine(({ flights }) => new Set(flights.map((f) => f.id)).size === flights.length, 'Backup contains duplicate IDs.');

export class HandleConflict extends Error {}

export function createActions(
  db: Database,
  store: Store,
  sources: ReturnType<typeof createSources>,
  legacy: boolean,
  contact?: string,
  initial?: Providers,
) {
  const { account } = store;
  const saved = db.query<{ value: string | null; handle: string | null }, [string]>(`
    SELECT value, handle FROM accounts LEFT JOIN preferences ON account=id WHERE id=?
  `).get(account)!;
  let settings: Settings = {
    ...(saved.value ? settingsSchema.parse(JSON.parse(saved.value)) : defaults),
    handle: saved.handle ?? undefined,
  };
  function persist(next: Settings) {
    const { handle, ...preferences } = next;
    if ((next.showTrips || next.showStats) && !handle) throw new Error('Choose a handle before publishing.');
    if (handle && handle !== settings.handle) {
      const reserved = db.query<{ account: string }, [string]>('SELECT account FROM handles WHERE handle=?').get(handle);
      if (reserved && reserved.account !== account) throw new HandleConflict('That handle is already taken.');
      if (!reserved) db.run('INSERT INTO handles VALUES (?, ?)', [handle, account]);
      db.run('UPDATE accounts SET handle=? WHERE id=?', [handle, account]);
    }
    db.run('INSERT OR REPLACE INTO preferences VALUES (?, ?)', [account, JSON.stringify(preferences)]);
    settings = next;
    return settings;
  }
  const tracksEnabled = process.env.TRACKS_ENABLED?.trim().toLowerCase() !== 'false';
  function connect(providers: Providers) {
    const monitor = createMonitor(db, store, providers, () => settings, contact);
    const reports = providers.name === 'FlightAware' ? undefined : monitor.reports;
    const tracker = createTracker(db, store, reports, tracksEnabled);
    return { providers, monitor, tracker };
  }
  let { providers, monitor, tracker } = connect(initial ?? sources.current());
  const restore = db.transaction((data: z.infer<typeof backupSchema>) => {
    store.replace(data.flights);
    tracker.restore(data.tracks);
    monitor.clear();
    // A backup cannot publish data or claim, change or release an account's handle.
    persist({ ...data.settings, handle: settings.handle, showTrips: false, showStats: false });
  });

  return {
    store,
    get monitor() { return monitor; },
    get tracker() { return tracker; },
    restore,
    changeSource(input: unknown) {
      return sources.change(input, {
        async stop() {
          tracker.stop();
          await monitor.stop();
        },
        restart() {
          ({ providers, monitor, tracker } = connect(sources.current()));
        },
        setFrequency(checkFrequency) {
          persist({ ...settings, checkFrequency });
        },
      });
    },
    backup() {
      const flights = store.flights();
      const { handle, ...preferences } = settings;
      return { version: 1, settings: preferences, flights, tracks: tracker.backup(flights) };
    },
    get settings() {
      return settings;
    },
    publicProfile() {
      return settings.handle ? profile('', settings, store.flights(), monitor.reports()) : null;
    },
    sharedTrip(token: string) {
      const legs = store.links.read(token);
      return legs && {
        ...publicIdentity('', settings),
        trips: [publicTrip(legs, monitor.reports(), 'link')],
        publicKey: legs.some((leg) => leg.outcome === 'planned') ? monitor.tripPush.publicKey || undefined : undefined,
      };
    },
    info(flights = store.flights()): Omit<Overview, 'reports' | 'tracks'> {
      const usage = providers.primary.usage();
      return {
        account, legacy, name: '', sources: sources.info(flights),
        contact: providers.name === 'AeroDataBox' ? contact : undefined,
        settings,
        health: monitor.health(),
        usage: providers.name === 'FlightAware'
          ? { ...usage, provider: providers.name }
          : { ...usage, provider: usage.enabled ? providers.name : 'None', ...providers.regional.usage() },
      };
    },
    updateSettings: db.transaction((patch: Partial<Settings>) => persist({ ...settings, ...patch })).immediate,
    tick() {
      void monitor.tick().catch(() => console.error('Monitoring cycle failed.'));
      if (tracksEnabled) {
        void tracker.tick().catch(() => console.error('Track update failed.'));
      }
    },
  };
}

export type Actions = ReturnType<typeof createActions>;
