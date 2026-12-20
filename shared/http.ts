import type { Flight, FlightData, Report, Settings } from './model';
import type { Stats } from './stats';

export interface LoginMethods {
  password: boolean;
  oidc: boolean;
}

export interface Overview extends Omit<FlightData, 'flights'> {
  settings: Settings;
  health: { publicKey: string; alerts: boolean; message?: string };
  usage: { enabled: boolean; used: number; limit: number } & (
    | { provider: 'FlightAware' }
    | { provider: 'AeroDataBox'; china: boolean; chinaCalls: number; japan: boolean }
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
export interface PublicProfile {
  name: string;
  avatar?: string;
  publicKey?: string;
  trips?: PublicLeg[][];
  years?: Record<string, Stats>;
}
