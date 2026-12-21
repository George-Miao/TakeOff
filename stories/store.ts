import { useState } from 'react';
import type { Overview } from '@shared/http';
import type { useFlights as useStoredFlights } from '@/hooks/useFlights';
import { defaults, type Flight } from '@shared/model';
import type { Conflict } from '@shared/sync';
import { connection, history, id, onward, report, tracks } from './fixtures';

// Story scenarios control sign-in and provider availability independently of the dev server.
export const mockPreview = false;

export const traveler = {
  displayName: 'Morgan Lee',
  avatar: new URL('../client/styles/dusk.svg', import.meta.url).href,
};

export const overview: Overview = {
  account: id(500), legacy: false, name: '', settings: defaults,
  sources: {
    writable: true,
    providers: {
      FlightAware: { used: 112, limit: 500, affected: 0 },
      AeroDataBox: { used: 0, limit: 400, affected: 2 },
    },
  },
  usage: { provider: 'FlightAware', enabled: true, limit: 500, used: 112 },
  health: { alerts: true, publicKey: 'storybook' },
  reports: { [id(1)]: [report({ gate: '14', terminal: '8', arrivalTerminal: '5', aircraft: 'Boeing 777-300ER' })] },
  tracks: { [id(100)]: tracks.ready, [id(115)]: tracks.review, [id(130)]: tracks.failed },
};

export const logbook = [...connection, ...onward, ...history];
export const pending = () => new Promise<never>(() => { });

export interface Scenario {
  flights?: Flight[];
  data?: Partial<Overview>;
  device?: 'saved' | 'signed-out' | 'opening' | 'blocked' | 'full';
  secure?: boolean;
  loading?: boolean;
  pending?: number;
  conflicts?: Conflict[];
  error?: string;
  sync?: 'busy' | 'failed';
  online?: boolean;
  worker?: boolean;
  push?: 'subscribed' | 'denied' | 'unavailable' | 'error';
}

// Only the Storybook Vite build resolves the two persistence modules here. Keep the
// dashboard effects, navigation, editor and API clients on their actual code paths.
function createSession(scenario: Scenario) {
  const data = { ...overview, ...scenario.data };
  return { scenario, data, flights: scenario.flights ?? logbook, cached: scenario.device !== 'signed-out', subscribed: scenario.push === 'subscribed' };
}

export let session = createSession({});
export function resetSession(scenario: Scenario = {}) {
  session = createSession(scenario);
}

export async function currentAccount() {
  return (await readDevice())?.account;
}

export async function readDevice() {
  if (session.scenario.device === 'opening') return pending();
  if (session.scenario.device === 'blocked') throw new Error('Storage is disabled.');
  return session.cached ? session.data : undefined;
}

export async function saveDevice(data: Overview) {
  if (session.scenario.device === 'full') throw new Error('Storage quota exceeded.');
  session.data = data;
  session.cached = true;
}

export async function forgetDevice() {
  session.cached = false;
}

export async function clearFlights(account: string, end: () => Promise<void>) {
  if (session.data.account !== account) throw new Error('Account changed.');
  await end();
  session.flights = session.scenario.flights ?? logbook;
}

function sync() {
  return session.scenario.sync === 'busy' ? pending() : Promise.resolve();
}

export function useFlights(initial: Overview): ReturnType<typeof useStoredFlights> {
  if (initial.account !== session.data.account) throw new Error('Account changed.');
  const { scenario } = session;
  const [flights, setFlights] = useState(session.flights);
  const [conflicts, setConflicts] = useState(scenario.conflicts ?? []);
  const [queued, setQueued] = useState(scenario.pending ?? 0);

  async function save(changed: Flight[], remove: string[] = []) {
    const byId = new Map(flights.map((flight) => [flight.id, flight]));
    for (const flight of changed) byId.set(flight.id, flight);
    for (const id of remove) byId.delete(id);
    session.flights = Array.from(byId.values());
    setFlights(session.flights);
    if (!navigator.onLine) setQueued(queued + changed.length + remove.length);
  }

  return {
    flights, conflicts, pending: queued + conflicts.length, ready: !scenario.loading,
    error: scenario.error, sync, save,
    async resolve(id, choice) {
      const selected = conflicts.find((conflict) => conflict.id === id)![choice];
      if (selected) await save([selected]);
      else await save([], [id]);
      setConflicts(conflicts.filter((conflict) => conflict.id !== id));
    },
  };
}
