import { airlineCode } from '../shared/airline';
import { isUpcoming, journeys } from '../shared/journeys';
import { publishable } from '../shared/live';
import { statistics } from '../shared/stats';
import type { PublicProfile } from '../shared/http';
import type { Flight, Report, Settings } from '../shared/model';

export function profile(
  name: string,
  settings: Settings,
  flights: Flight[],
  reports: Record<string, Report[]>,
  now = Date.now(),
): PublicProfile | null {
  if (!settings.showTrips && !settings.showStats) return null;
  const view: PublicProfile = { name };
  const hidden = new Set(
    flights.filter((f) => f.hidden || f.source === 'flightaware').map((f) => f.tripId ?? f.id),
  );
  const visible = flights.filter((f) => !hidden.has(f.tripId ?? f.id));
  if (settings.showTrips) {
    view.trips = journeys(visible)
      .filter((legs) => legs.some((f) => isUpcoming(f, now)))
      .map((legs) =>
        legs.map((f) => {
          const own = f.source !== 'aerodatabox';
          return {
            from: f.from,
            to: f.to,
            date: f.date,
            outcome: f.outcome,
            airline: own ? airlineCode(f.number.trim()) : undefined,
            departure: own ? f.departure : undefined,
            arrival: own ? f.arrival : undefined,
            report: publishable(reports[f.id] ?? [], now),
          };
        }),
      );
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
