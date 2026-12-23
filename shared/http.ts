import type { CheckFrequency, Flight, FlightData, Provider, Report, Settings } from './model';
import type { ActivityYear, FlightReport, PublicRecord } from './report';
import type { Stats } from './stats';

export type Source = Provider | 'None';
export interface Sources {
  writable: boolean;
  providers: Record<Provider, { limit: number; used: number; affected: number }>;
}
export interface SourceChange {
  provider: Source;
  key?: string;
  limit?: number;
  checkFrequency?: CheckFrequency;
  match?: boolean;
}
export interface SourceResult {
  matched: number;
  missing: number;
  ambiguous: number;
  failed: number;
}

export interface Overview extends Omit<FlightData, 'flights'> {
  account: string;
  legacy: boolean;
  sources: Sources;
  settings: Settings;
  health: { publicKey: string; alerts: boolean; message?: string };
  usage: { enabled: boolean; used: number; limit: number } & (
    | { provider: 'FlightAware' }
    | { provider: 'AeroDataBox' | 'None'; china: boolean; chinaCalls: number; japan: boolean }
  );
  contact?: string;
  name: string;
}
type Times = 'departure' | 'arrival' | 'actualDeparture' | 'actualArrival';
export interface PublicLeg extends Pick<Flight,
  | 'from' | 'to' | 'date' | 'outcome' | 'divertedTo' | Times
  | 'departureGate' | 'arrivalGate' | 'departureTerminal' | 'arrivalTerminal'
> {
  airline?: string;
  report?: Pick<Report,
    | 'source' | 'at' | 'fetched' | 'validUntil' | 'status' | Times
    | 'gate' | 'arrivalGate' | 'terminal' | 'arrivalTerminal'
  >;
}
type PublicPeriod = Stats & { report: Omit<FlightReport<PublicRecord>, 'activity' | 'rankings'> & {
  rankings: Pick<FlightReport['rankings'], 'airline' | 'aircraft'>;
} };
// All period comparisons use the same monthly series.
export type PublicYears = Record<string, PublicPeriod> & { all: PublicPeriod & { activity: ActivityYear[] } };

export interface PublicProfile {
  name: string;
  avatar?: string;
  publicKey?: string;
  trips?: PublicLeg[][];
  years?: PublicYears;
}
