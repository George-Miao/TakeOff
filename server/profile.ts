import { airlineCode } from '../shared/airline';
import { codes, names } from '../shared/data/airlines.json';
import { isUpcoming, journeys } from '../shared/journeys';
import { publishable, resolve } from '../shared/live';
import { flightReport, type FlightReport, type Group, type PublicRecord, type RecordEntry } from '../shared/report';
import { statistics } from '../shared/stats';
import type { PublicLeg, PublicProfile } from '../shared/http';
import type { Flight, Report, Settings } from '../shared/model';

// A trip link can show operational updates, never the full report (position, aircraft IDs, etc.).
function linkedReport(reports: Report[], now: number): PublicLeg['report'] {
  const live = resolve(reports, now);
  if (!live) return;
  const { status, departure, arrival, actualDeparture, actualArrival, gate, terminal, arrivalGate, arrivalTerminal } = live;
  if (!status && !departure && !arrival && !actualDeparture && !actualArrival &&
    !gate && !terminal && !arrivalGate && !arrivalTerminal) return;
  return {
    source: live.source, at: live.at, fetched: live.fetched, validUntil: live.validUntil,
    status, departure, arrival, actualDeparture, actualArrival, gate, terminal, arrivalGate, arrivalTerminal,
  };
}

export function publicTrip(
  legs: Flight[],
  reports: Record<string, Report[]>,
  audience: 'profile' | 'link',
  now = Date.now(),
): PublicLeg[] {
  return legs.map((f) => {
    const own = f.source !== 'aerodatabox';
    const updates = reports[f.id] ?? [];
    const leg: PublicLeg = {
      from: f.from,
      to: f.to,
      date: f.date,
      outcome: f.outcome,
      airline: own ? airlineCode(f.number.trim()) : undefined,
      departure: own || audience === 'link' ? f.departure : undefined,
      arrival: own || audience === 'link' ? f.arrival : undefined,
    };
    if (audience === 'profile') {
      leg.report = publishable(updates, now);
    } else {
      leg.report = linkedReport(updates, now);
      leg.actualDeparture = f.actualDeparture;
      leg.actualArrival = f.actualArrival;
      leg.divertedTo = f.divertedTo;
      leg.departureGate = f.departureGate;
      leg.arrivalGate = f.arrivalGate;
      leg.departureTerminal = f.departureTerminal;
      leg.arrivalTerminal = f.arrivalTerminal;
    }
    return leg;
  });
}

export function publicIdentity(name: string, settings: Settings) {
  return { name: settings.displayName ?? name, avatar: settings.avatar || undefined };
}

const carriers: Record<string, number> = codes;
// Aircraft is a free-text field. Publish only recognizable model designations, never a tail or a note.
const model = /^(?:AIRBUS |BOEING |EMBRAER |BOMBARDIER )?((?:A(?:220|3[0-5]0|318|319|321|380)|B?7[0-8]7|E1[79][05]|CRJ(?:100|200|700|900|1000)|ATR ?(?:42|72))(?:-\d{1,3})?(?:NEO|CEO|ER|LR|XLR|F| MAX (?:7|8|9|10))?)$/;

function publicRank(flight: Flight, group: Group) {
  if (flight.source === 'aerodatabox' || group === 'registration') return;
  if (group === 'aircraft') {
    const code = flight.aircraft?.trim().toUpperCase();
    return code && model.exec(code)?.[1].replace(/^B7/, '7').replace(/(?:NEO|CEO)$/, (suffix) => suffix.toLowerCase());
  }
  const airline = flight.airline?.trim().toUpperCase();
  const key = airline && Object.hasOwn(carriers, airline) ? airline : airlineCode(flight.number.trim());
  if (key && Object.hasOwn(carriers, key)) return names[carriers[key]] ?? key;
}

function publicRecord({ title, metric, value, flights }: RecordEntry): PublicRecord {
  const record: PublicRecord = { title, metric, value: Math.round(value) };
  // Only distance records describe a route already in the undirected route list.
  if (metric === 'km') {
    const { from, to, divertedTo } = flights[0];
    const end = divertedTo ?? to;
    record.route = from < end ? { from, to: end } : { from: end, to: from };
  }
  return record;
}

function publicPeriod(flights: Flight[], { arrivals, rankings, records }: FlightReport<RecordEntry>) {
  const { airline, aircraft } = rankings;
  return {
    ...statistics(flights, undefined, publicRank),
    report: { arrivals, rankings: { airline, aircraft }, records: records.map(publicRecord) },
  };
}

export function profile(
  name: string,
  settings: Settings,
  flights: Flight[],
  reports: Record<string, Report[]>,
  now = Date.now(),
): PublicProfile | null {
  if (!settings.showTrips && !settings.showStats) return null;
  const view: PublicProfile = publicIdentity(name, settings);
  const hidden = new Set<string>();
  for (const f of flights) {
    if (f.hidden) hidden.add(f.tripId ?? f.id);
  }
  const visible = flights.filter((f) => !hidden.has(f.tripId ?? f.id));
  if (settings.showTrips) {
    view.trips = journeys(visible)
      .filter((legs) => legs.some((f) => isUpcoming(f, now)))
      .map((legs) => publicTrip(legs, reports, 'profile', now));
  }
  if (settings.showStats) {
    const byYear = new Map<string, Flight[]>();
    for (const flight of visible) {
      if (flight.outcome !== 'flown') continue;
      const year = flight.date.slice(0, 4);
      const group = byYear.get(year);
      if (group) group.push(flight);
      else byYear.set(year, [flight]);
    }
    const lifetime = flightReport(visible, 'all', publicRank);
    const all = { ...publicPeriod(visible, lifetime), activity: lifetime.activity };
    view.years = { all };
    for (const [year, legs] of byYear) {
      view.years[year] = publicPeriod(legs, flightReport(legs, undefined, publicRank));
    }
  }
  return view;
}
