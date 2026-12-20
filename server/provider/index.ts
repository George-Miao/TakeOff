import type { Database } from 'bun:sqlite';
import { flightAwareUnits } from '../../shared/status-checks';
import { createAero, type Aero } from './aerodatabox';
import { createFlightAware, type FlightAware } from './flightaware';
import { createRegional, type Regional } from './regional';

// AeroAPI Personal does not permit combining live feeds or using it as backfill.
export type Providers =
  | { name: 'FlightAware'; primary: FlightAware }
  | { name: 'AeroDataBox'; primary: Aero; regional: Regional };

export function createProviders(db: Database, contact?: string): Providers {
  const key = process.env.FLIGHTAWARE_KEY?.trim();
  if (key) {
    const limit = Number(process.env.FLIGHTAWARE_UNITS ?? flightAwareUnits);
    const primary = createFlightAware(db, { key, limit, now: Date.now, send: fetch });
    return { name: 'FlightAware', primary };
  }
  if (process.env.ODPT_KEY && !contact) throw new Error('Provide CONTACT_EMAIL for ODPT attribution.');
  return { name: 'AeroDataBox', primary: createAero(db), regional: createRegional(db) };
}
