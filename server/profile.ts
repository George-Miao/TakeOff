import { airlineCode } from '../shared/airline';
import { isUpcoming, journeys } from '../shared/journeys';
import { publishable, resolve } from '../shared/live';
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
    view.years = { all: statistics(visible) };
    for (const [year, legs] of byYear) view.years[year] = statistics(legs);
  }
  return view;
}
