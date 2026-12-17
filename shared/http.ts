import type { Flight, FlightData, Report, Settings } from './model';
import type { Stats } from './stats';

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
export interface PublicLeg extends Pick<Flight, 'from' | 'to' | 'date' | 'outcome' | 'departure' | 'arrival'> {
  airline?: string;
  report?: Pick<Report, 'source' | 'at' | 'fetched' | 'validUntil' | 'status' | 'departure' | 'arrival'>;
}
export interface PublicProfile {
  name: string;
  trips?: PublicLeg[][];
  years?: Record<string, Stats>;
}
