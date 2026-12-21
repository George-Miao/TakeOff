import type { Aero } from './aerodatabox';
import type { FlightAware } from './flightaware';
import type { Regional } from './regional';

// AeroAPI Personal does not permit combining live feeds or using it as backfill.
export type Providers =
  | { name: 'FlightAware'; primary: FlightAware }
  | { name: 'AeroDataBox'; primary: Aero; regional: Regional };
