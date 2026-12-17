import { toInstant } from './airports';
import type { Flight } from './model';

export function start(f: Pick<Flight, 'departure' | 'actualDeparture' | 'takeoff' | 'date' | 'from'>): number {
  return Date.parse(f.departure ?? f.actualDeparture ?? f.takeoff ?? toInstant(f.date, '00:00', f.from) ?? f.date);
}

export function journeys(flights: Flight[]): Flight[][] {
  const groups = new Map<string, Flight[]>();
  for (const flight of flights) {
    const key = flight.tripId ?? flight.id;
    const group = groups.get(key);
    if (group) group.push(flight);
    else groups.set(key, [flight]);
  }
  const byTime = (a: Flight, b: Flight) => start(a) - start(b);
  return Array.from(groups.values(), (legs) => legs.sort(byTime)).sort((a, b) => byTime(a[0], b[0]));
}

export function isUpcoming(flight: Flight, now: number) {
  if (flight.outcome !== 'planned') return false;
  // Missing status is not an arrival. Bound the display of orphaned bookings.
  const end = flight.arrival ? Date.parse(flight.arrival) : start(flight) + 24 * 3600_000;
  return now < end + 12 * 3600_000;
}
