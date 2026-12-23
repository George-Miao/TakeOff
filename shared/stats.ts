import { airport, distanceKm } from './airports';
import type { Flight } from './model';

type Duration = { flights: number; minutes: number };
type Connection = { from: string; to: string; count: number };
type Stop = { code: string; count: number };

// Only airport codes appear as text in the totals.
export type Stats = {
  flights: number;
  distanceKm: number;
  distanceFlights: number;
  duration: { actual: Duration; scheduled: Duration };
  airports: Stop[];
  routes: Connection[];
  countries: number;
  countryAirports: number;
  airlines: number;
  airlineFlights: number;
  aircraft: number;
  aircraftFlights: number;
  delays: { measured: number; count: number; minutes: number };
};

export function minutesBetween(start?: string, end?: string) {
  return start && end ? (Date.parse(end) - Date.parse(start)) / 60_000 : undefined;
}

function elapsed(start?: string, end?: string) {
  const minutes = minutesBetween(start, end);
  return minutes !== undefined && minutes > 0 ? minutes : undefined;
}

export function knownName(value?: string) {
  const name = value?.trim().replace(/\s+/g, ' ').toLowerCase();
  if (name && name !== 'unknown' && name !== 'n/a') return name;
}

// Use complete, like-for-like pairs. The original schedule does not describe a diversion.
export function flightTimes(f: Flight) {
  const diverted = f.divertedTo !== undefined && f.divertedTo !== f.to;
  const airborne = elapsed(f.takeoff, f.landing);
  const actual = elapsed(f.actualDeparture, f.actualArrival) ?? airborne;
  const minutes = actual ?? (diverted
    ? undefined
    : (elapsed(f.departure, f.arrival) ?? elapsed(f.scheduledTakeoff, f.scheduledLanding)));
  const delay = diverted ? undefined
    : (minutesBetween(f.arrival, f.actualArrival) ?? minutesBetween(f.scheduledLanding, f.landing));
  return { actual, minutes, airborne, delay };
}

// Callers select visibility: hidden trips still count in the owner's own logbook.
export function statistics(
  flights: Flight[],
  year?: number,
  rankName?: (flight: Flight, group: 'airline' | 'aircraft') => string | undefined,
): Stats {
  const routes = new Map<string, Connection>();
  const airlines = new Set<string>();
  const aircraft = new Set<string>();
  const duration = { actual: { flights: 0, minutes: 0 }, scheduled: { flights: 0, minutes: 0 } };
  const delays = { measured: 0, count: 0, minutes: 0 };
  let count = 0;
  let airlineFlights = 0;
  let aircraftFlights = 0;

  for (const f of flights) {
    if (f.outcome !== 'flown' || (year !== undefined && Number(f.date.slice(0, 4)) !== year)) continue;
    count++;
    const destination = f.divertedTo ?? f.to;
    // Count both directions together, independent of itinerary order.
    const from = f.from < destination ? f.from : destination;
    const to = f.from < destination ? destination : f.from;
    const key = `${from}-${to}`;
    const route = routes.get(key);
    if (route) route.count++;
    else routes.set(key, { from, to, count: 1 });

    const airline = knownName(rankName ? rankName(f, 'airline') : f.airline);
    const type = knownName(rankName ? rankName(f, 'aircraft') : f.aircraft);
    if (airline) {
      airlines.add(airline);
      airlineFlights++;
    }
    if (type) {
      aircraft.add(type);
      aircraftFlights++;
    }

    const { actual, minutes, delay } = flightTimes(f);
    if (minutes !== undefined) {
      const total = actual === undefined ? duration.scheduled : duration.actual;
      total.minutes += minutes;
      total.flights++;
    }
    if (delay === undefined) continue;
    delays.measured++;
    if (delay >= 15) {
      delays.count++;
      delays.minutes += delay;
    }
  }

  const stops = new Map<string, Stop>();
  function visit(code: string, visits: number) {
    const stop = stops.get(code);
    if (stop) stop.count += visits;
    else stops.set(code, { code, count: visits });
  }
  let km = 0;
  let distanceFlights = 0;
  for (const route of routes.values()) {
    visit(route.from, route.count);
    if (route.from !== route.to) visit(route.to, route.count);
    const distance = distanceKm(route.from, route.to);
    if (distance !== undefined) {
      km += distance * route.count;
      distanceFlights += route.count;
    }
  }
  const countries = new Set<string>();
  let countryAirports = 0;
  for (const code of stops.keys()) {
    const country = airport(code)?.country;
    if (country) {
      countries.add(country);
      countryAirports++;
    }
  }

  duration.actual.minutes = Math.round(duration.actual.minutes);
  duration.scheduled.minutes = Math.round(duration.scheduled.minutes);
  delays.minutes = Math.round(delays.minutes);
  return {
    flights: count,
    distanceKm: km,
    distanceFlights,
    duration,
    delays,
    countries: countries.size,
    countryAirports,
    airlines: airlines.size,
    airlineFlights,
    aircraft: aircraft.size,
    aircraftFlights,
    airports: [...stops.values()].sort((a, b) => b.count - a.count || a.code.localeCompare(b.code)),
    routes: [...routes.values()].sort(
      (a, b) => b.count - a.count || a.from.localeCompare(b.from) || a.to.localeCompare(b.to),
    ),
  };
}
