import type { PublicLeg } from '@shared/http';
import { start } from '@shared/journeys';
import { resolve, statusHours, supportsUpdates } from '@shared/live';
import type { Flight, FlightData, Provider, Report, Route } from '@shared/model';
import { parts, type Schedule } from '@/travel/timing';

export function refreshableFlights(flights: Flight[], provider: Provider, now: number) {
  const horizon = now + statusHours[provider] * 3_600_000;
  return flights.filter((flight) => {
    if (flight.outcome !== 'planned' || !supportsUpdates(flight, provider)) return false;
    // Regional feeds remain available independently of AeroDataBox.
    if (provider !== 'FlightAware') return true;
    return !!(flight.operatingNumber?.trim() || flight.number.trim()) && start(flight) <= horizon;
  }).sort((a, b) => start(a) - start(b));
}

// Time can put a flight up for review. It cannot establish arrival or cancellation.
export function needsReview(flight: Schedule, report: Report | undefined, now: number) {
  if (flight.outcome !== 'planned') return flight.outcome === 'review';
  if (report?.status === 'uncertain' || report?.status === 'diverted') return true;
  if (
    report?.status === 'airborne' ||
    report?.status === 'departed' ||
    report?.status === 'boarding' ||
    report?.status === 'landed'
  )
    return false;
  const arrival = flight.actualArrival ?? report?.actualArrival ?? report?.arrival ?? flight.arrival;
  if (arrival) return Date.parse(arrival) < now;
  return flight.date < parts(new Date(now).toISOString(), flight.from).date;
}

// Active trips can include a leg already in the air. Only draw the legs still ahead.
function departsLater(flight: Schedule, report: Report | undefined, now: number) {
  if (
    flight.divertedTo || flight.actualDeparture || flight.takeoff || flight.landing || flight.actualArrival ||
    report?.actualDeparture || report?.takeoff || report?.landing || report?.actualArrival
  ) return false;
  switch (report?.status) {
    case 'departed':
    case 'airborne':
    case 'landed':
    case 'arrived':
      return false;
  }
  const departure = report?.departure ?? flight.departure ?? flight.scheduledTakeoff;
  return (departure ? Date.parse(departure) : start(flight)) > now;
}

export function publicOverview(trips: PublicLeg[][], now: number, single = false) {
  const [main, ...later] = trips;
  const routes: Route[] = [];
  let focus: PublicLeg | undefined;
  for (const trip of trips) {
    for (const leg of trip) {
      if (leg.outcome !== 'planned' || needsReview(leg, leg.report, now) || leg.report?.status === 'canceled') continue;
      if (trip === main) focus ??= leg;
      if (!single && departsLater(leg, leg.report, now)) routes.push(leg);
    }
  }
  focus ??= main?.find((leg) => leg.outcome === 'planned');
  if (single) return { main, focus: focus ?? main[0], later, routes: main, review: [] };
  return { main, focus, later, routes, review: [] };
}

export function flightOverview(flights: Flight[], reports: FlightData['reports'], now: number) {
  const active = new Set<string>();
  const review: Flight[] = [];
  const routes: Route[] = [];
  for (const leg of flights) {
    if (leg.outcome === 'flown') continue;
    if (leg.outcome !== 'planned') {
      review.push(leg);
      continue;
    }
    const report = resolve(reports[leg.id] ?? [], now);
    if (needsReview(leg, report, now) || report?.status === 'canceled') {
      review.push(leg);
      continue;
    }
    active.add(leg.id);
    if (departsLater(leg, report, now)) routes.push(leg);
  }
  review.sort((a, b) => start(b) - start(a));
  return { active, review, routes };
}
