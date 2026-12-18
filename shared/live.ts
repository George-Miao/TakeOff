import type { Flight, Provider, Report } from './model';

export const statusHours: Record<Provider, number> = { FlightAware: 48, AeroDataBox: 72 };

export function supportsUpdates(flight: Flight, provider: Provider) {
  return flight.source !== (provider === 'FlightAware' ? 'aerodatabox' : 'flightaware');
}

const minute = 60_000;

// A new fetch must not turn an old observation into a fresh one. For dynamic
// boards the adapter also clips validUntil to the feed's own update deadline.
export function expiresAt(r: Report): number {
  const fetched = Date.parse(r.fetched);
  const at = Date.parse(r.at);
  const limit = Date.parse(r.validUntil);
  if (!Number.isFinite(at) || !Number.isFinite(fetched) || at > fetched + 5 * minute) return NaN;
  switch (r.source) {
    case 'AeroDataBox':
    case 'FlightAware':
      return Math.min(limit, Math.min(at, fetched) + 360 * minute);
    case 'VariFlight':
      return Math.min(limit, Math.min(at, fetched) + 30 * minute);
    case 'Avinor':
      return Math.min(limit, Math.min(at, fetched) + 6 * minute);
    case 'TPE':
      return Math.min(limit, Math.min(at, fetched) + 10 * minute);
    case 'FAA':
      return Math.min(limit, Math.min(at, fetched) + 2 * minute);
    case 'ODPT':
      return limit;
  }
}

function current(reports: Report[], now: number, open: boolean) {
  const list = reports.filter((r) => {
    // Avinor requires a link next to its data. Only the dedicated Settings row can display it.
    if (r.source === 'Avinor') return false;
    if (open && r.source !== 'TPE' && r.source !== 'AeroDataBox') return false;
    return Date.parse(r.fetched) <= now + 5 * minute && expiry(r, open) > now;
  });
  list.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || Date.parse(b.fetched) - Date.parse(a.fetched));
  return list.filter((r, i) => list.findIndex((item) => item.source === r.source) === i);
}

function expiry(r: Report, open: boolean) {
  return open ? Math.min(expiresAt(r), Date.parse(r.at) + 30 * minute) : expiresAt(r);
}

function combine(reports: Report[], now: number, open: boolean): Report | undefined {
  const list = current(reports, now, open);
  if (list.length === 0) return;
  const legs = list.filter((r) => r.source !== 'FAA');
  const states = legs.filter((r) => r.status && r.status !== 'unknown');
  // A freshly fetched origin board may still say "departed" after a
  // confirmed arrival. Conflicting disruption reports remain uncertain.
  const lead = states.find((r) => r.status === 'arrived') ?? states[0] ?? legs[0] ?? list[0];
  const { source, at, fetched } = lead;
  const validUntil = new Date(Math.min(...list.map((r) => expiry(r, open)))).toISOString();
  const out: Report = { source, at, fetched, validUntil };
  if (legs.length) {
    const disruption = states.find(
      (r) => r.status === 'canceled' || r.status === 'diverted' || r.status === 'uncertain',
    );
    out.status = disruption && states.some((r) => r.status !== disruption.status) ? 'uncertain' : lead.status;
  }

  // Whitelist public fields from original short-lived observations only. In
  // particular, never publish an owner merge, a position, or an aircraft ID.
  for (const field of ['departure', 'arrival'] as const) {
    const revised = legs.find((r) => r[field])?.[field];
    if (revised) out[field] = revised;
  }
  if (open) return out.status || out.departure || out.arrival ? out : undefined;

  for (const field of ['gate', 'terminal', 'arrivalGate', 'arrivalTerminal', 'belt'] as const) {
    const local = legs.find((r) => r.source === 'TPE' && r[field]);
    const value = (local ?? legs.find((r) => r[field]))?.[field];
    if (value) out[field] = value;
  }
  for (const field of [
    'actualDeparture',
    'actualArrival',
    'takeoff',
    'landing',
    'aircraft',
    'registration',
    'callSign',
    'hex',
  ] as const) {
    const value = legs.find((r) => r[field])?.[field];
    if (value) out[field] = value;
  }
  const context = list.find((r) => r.source === 'FAA')?.context ?? legs.find((r) => r.context)?.context;
  if (context) out.context = context;
  for (const leg of legs) {
    if (!leg.position) continue;
    const observed = leg.position[2] ?? Date.parse(leg.at);
    if (observed <= now + minute && observed > now - 15 * minute) {
      out.position = leg.position;
      break;
    }
  }
  return out;
}

export function resolve(reports: Report[], now = Date.now()): Report | undefined {
  return combine(reports, now, false);
}

export function publishable(reports: Report[], now = Date.now()): Report | undefined {
  return combine(reports, now, true);
}
