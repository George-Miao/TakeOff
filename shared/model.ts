import { z } from 'zod';

// The browser shell deliberately disallows runtime code generation.
if (typeof window !== 'undefined') z.config({ jitless: true });

const code = z.string().regex(/^[A-Z0-9]{3,4}$/);
const instant = z.iso.datetime({ offset: true });
const short = z.string().max(130);
const gate = short.trim().toUpperCase().optional();
export const checkFrequency = z.enum(['low', 'mid', 'high']);
export type CheckFrequency = z.infer<typeof checkFrequency>;
export const flightSchema = z.object({
  id: z.uuid(),
  number: z.string().max(16),
  date: z.iso.date(), // Service day at the departure airport, never a UTC date.
  from: code,
  to: code,
  outcome: z.enum(['planned', 'flown', 'review', 'canceled', 'skipped']),
  source: z.enum(['manual', 'flighty', 'byair', 'aerodatabox', 'flightaware']),
  sourceId: short.optional(),
  airline: short.optional(),
  operatingNumber: short.optional(),
  departure: instant.optional(),
  arrival: instant.optional(),
  departureTerminal: short.trim().optional(),
  arrivalTerminal: short.trim().optional(),
  departureGate: gate,
  arrivalGate: gate,
  actualDeparture: instant.optional(),
  actualArrival: instant.optional(),
  takeoff: instant.optional(),
  landing: instant.optional(),
  scheduledTakeoff: instant.optional(),
  scheduledLanding: instant.optional(),
  divertedTo: code.optional(),
  aircraft: short.optional(),
  registration: short.optional(),
  seat: short.optional(),
  cabin: short.optional(),
  notes: z.string().max(10000).optional(),
  tripId: z.uuid().optional(),
  hidden: z.boolean().optional(),
  muted: z.boolean().optional(),
  checkFrequency: checkFrequency.optional(),
});
export type Flight = z.infer<typeof flightSchema>;
export type Status =
  | 'unknown'
  | 'scheduled'
  | 'boarding'
  | 'delayed'
  | 'departed'
  | 'airborne'
  | 'landed'
  | 'arrived'
  | 'diverted'
  | 'canceled'
  | 'uncertain';
export type Provider = 'AeroDataBox' | 'FlightAware';
export type Feed = Provider | 'VariFlight' | 'ODPT' | 'FAA' | 'Avinor' | 'TPE';
export interface Report {
  source: Feed;
  at: string; // ISO timestamp of observation
  fetched: string;
  validUntil: string;
  status?: Status;
  departure?: string;
  arrival?: string; // revised ISO estimates or actuals, not schedules
  gate?: string;
  terminal?: string;
  arrivalGate?: string;
  arrivalTerminal?: string;
  belt?: string;
  actualDeparture?: string;
  actualArrival?: string;
  takeoff?: string;
  landing?: string;
  registration?: string;
  callSign?: string;
  hex?: string;
  aircraft?: string;
  context?: string;
  position?: Point;
}
export interface Match {
  flight: Flight;
  report?: Report;
}
export type Search = { date: string; number: string } | { date: string; from: string; to: string };
export type Point = [latitude: number, longitude: number, epochMs?: number];
export interface Track {
  paths: Point[][];
  source: 'adsb.lol' | 'GPX' | 'KML';
  partial: boolean;
  distanceKm?: number;
}
export interface TrackInfo {
  state: 'queued' | 'recording' | 'ready' | 'missing' | 'review' | 'failed';
  track?: Track;
  message?: string;
  candidates?: Track[];
}
export const alertEvents = [
  'gate',
  'terminal',
  'delay',
  'canceled',
  'diverted',
  'boarding',
  'takeoff',
  'landing',
  'baggage',
] as const;
export type AlertEvent = (typeof alertEvents)[number];
export const displayNameLimit = 64;
export const avatarSize = 128;
export const handlePattern = /^(?!logbook$)[a-z0-9][a-z0-9_-]{2,31}$/i;
export const settingsSchema = z.object({
  handle: z.string().trim().regex(handlePattern, 'Choose a handle with 3 to 32 letters, numbers, underscores or hyphens.').toLowerCase().optional(),
  displayName: z.string().trim().max(displayNameLimit).optional(),
  avatar: z.union([
    z.literal(''),
    z.string().max(32_768).regex(/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/, 'Expected a JPEG thumbnail.'),
  ]).optional(),
  showTrips: z.boolean(),
  showStats: z.boolean(),
  events: z.array(z.enum(alertEvents)).max(alertEvents.length),
  delayMinutes: z.number().int().min(1).max(240),
  checkFrequency: checkFrequency.default('mid'),
});
export type Settings = z.infer<typeof settingsSchema>;
export const defaults: Settings = {
  showTrips: false,
  showStats: false,
  events: ['gate', 'terminal', 'delay', 'canceled', 'diverted'],
  delayMinutes: 15,
  checkFrequency: 'mid',
};
export interface Route {
  from: string;
  to: string;
  paths?: Point[][];
  position?: Point;
}
export interface FlightData {
  flights: Flight[];
  reports: Record<string, Report[]>;
  tracks: Record<string, TrackInfo>;
}
export interface FlightActions extends FlightData {
  save: (flights: Flight[], remove?: string[]) => Promise<void>;
  edit: (flight?: Flight) => void;
  inspect: (flight: Flight) => void;
  sync: () => Promise<void>;
  online: boolean;
}
