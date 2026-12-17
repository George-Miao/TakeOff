import { localParts, toInstant } from '../../shared/airports';
import type { Flight, Report, Status } from '../../shared/model';

export const minute = 60_000;
export const interval = {
  Avinor: 3 * minute,
  TPE: 5 * minute,
  FAA: minute,
  ODPT: minute,
  VariFlight: 30 * minute,
};
export type Source = keyof typeof interval;
export type Download = (url: string, init?: RequestInit) => Promise<{ text: string; fetched: number }>;
export type Leg = Pick<Flight, 'from' | 'to' | 'departure' | 'arrival' | 'date'> & { numbers: string[] };
export interface Board {
  lookup(leg: Leg): Report | undefined;
  refreshMs?: number;
}

// Only these controlled errors can reach the UI. Fetch errors and vendor messages can contain keys.
export class FeedError extends Error { }

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError) throw new FeedError('Invalid JSON response');
    throw error;
  }
}

export function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function field(value: unknown) {
  const text = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : '';
  if (text && !/^(?:-+|N\/?A|TBD|null)$/i.test(text)) return text;
}

export function numberOf(value: unknown) {
  const parts = /^([A-Z0-9]{2}|[A-Z]{3})(\d{1,4})([A-Z]?)$/.exec(
    field(value)?.toUpperCase().replace(/[\s-]/g, '') ?? '',
  );
  if (!parts || !/[A-Z]/.test(parts[1])) return;
  const carrier = parts[1] === 'ANA' ? 'NH' : parts[1] === 'JAL' ? 'JL' : parts[1];
  return `${carrier}${Number(parts[2])}${parts[3]}`;
}

export function zoned(value: unknown) {
  const text = field(value);
  if (!text || !/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/.test(text)) return;
  const time = Date.parse(text);
  if (Number.isFinite(time)) return time;
}

export function localTime(value: unknown, code: string) {
  const text = field(value);
  if (!text) return;
  const timestamp = zoned(text);
  if (timestamp !== undefined) return new Date(timestamp).toISOString();
  const parts = /^(\d{4}-\d\d-\d\d)[ T](\d{1,2}:\d\d(?::\d\d)?)$/.exec(text);
  if (parts) return toInstant(parts[1], parts[2], code);
}

// The itinerary date belongs to the origin. An arrival board needs a booked arrival,
// not an assumed duration or the departure date reused in another time zone.
export function booked(leg: Leg, arrival: boolean, scheduled: string) {
  const expected = arrival ? leg.arrival : leg.departure;
  if (expected) return Math.floor(Date.parse(expected) / minute) === Math.floor(Date.parse(scheduled) / minute);
  return !arrival && localParts(scheduled, leg.from).date === leg.date;
}

export function observation(
  source: Source,
  fetched: number,
  at = fetched,
  until = fetched + 2 * interval[source],
): Report {
  return {
    source,
    at: new Date(at).toISOString(),
    fetched: new Date(fetched).toISOString(),
    validUntil: new Date(until).toISOString(),
  };
}

interface Movement {
  status?: Status;
  scheduled: string;
  estimate?: string;
  actual?: string;
  gate?: string;
  terminal?: string;
  belt?: string;
  aircraft?: string;
}

export function movement(report: Report, arrival: boolean, data: Movement) {
  const { actual, estimate, scheduled, gate, terminal } = data;
  const revised = actual ?? (estimate !== scheduled ? estimate : undefined);
  if (data.status) report.status = data.status;
  if (!actual && estimate && estimate > scheduled && (!data.status || data.status === 'scheduled'))
    report.status = 'delayed';
  if (data.aircraft) report.aircraft = data.aircraft;
  if (arrival) {
    if (gate) report.arrivalGate = gate;
    if (terminal) report.arrivalTerminal = terminal;
    if (data.belt) report.belt = data.belt;
    if (actual) report.actualArrival = actual;
    if (revised) report.arrival = revised;
  } else {
    if (gate) report.gate = gate;
    if (terminal) report.terminal = terminal;
    if (actual) report.actualDeparture = actual;
    if (revised) report.departure = revised;
  }
  return report;
}
