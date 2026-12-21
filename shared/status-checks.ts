import { statusHours } from './live';
import type { CheckFrequency, Provider } from './model';

export type CheckMode = Provider | 'webhook';
export const cruiseStart = 6 * 60;
export const approach = 45;
export const monthlyUnits = { FlightAware: 1000, AeroDataBox: 400 };
export const statusUnits = { FlightAware: 1, AeroDataBox: 2 };
export const monthlyFlights = { low: 20, mid: 10, high: 5 };

// Count slots reached in [start, end), at most one per minute. Anchoring them
// to the flight avoids drift from request latency and catch-up after downtime.
function slots(elapsed: number, start: number, end: number, budget: number) {
  if (elapsed < start) return 0;
  const span = end - start;
  const count = Math.min(span, budget);
  return elapsed >= end ? count : 1 + Math.floor((elapsed - start) * count / span);
}

export function flightAwareChecks(frequency: CheckFrequency, duration: number, elapsed = duration) {
  const budget = monthlyUnits.FlightAware / statusUnits.FlightAware / monthlyFlights[frequency];
  const dayBefore = -24 * 60;
  // FlightAware's lookup window excludes its upper endpoint.
  const start = frequency === 'low' ? dayBefore : 1 - statusHours.FlightAware * 60;
  // Mid starts a day earlier than Low but must still check more often on the final day.
  const early = frequency === 'mid'
    ? slots(elapsed, start, dayBefore, 6) + slots(elapsed, dayBefore, -180, 14)
    : slots(elapsed, start, -180, budget / 5);
  const final = Math.max(duration - approach, Math.ceil(duration * 2 / 3));
  // Spend half in the last three hours before departure. Reserve the last
  // check of the approach budget for arrival itself, even on very short legs.
  return early
    + slots(elapsed, -180, 0, budget / 2)
    + slots(elapsed, 0, final, budget / 5)
    + slots(elapsed, final, duration, budget / 10 - 1)
    + Number(elapsed >= duration);
}

// AeroDataBox departure milestones apply even with webhook coverage;
// recovery fills the gaps from three hours before departure without it.
export const checkPlans = {
  low: {
    departure: [-1440, -90, 30], recovery: 0, cruise: 240,
    arrival: [240, 120, 0],
  },
  mid: {
    departure: [-4320, -1440, -180, -30, 30], recovery: 60, cruise: 120,
    arrival: [240, 120, 45, 0],
  },
  high: {
    departure: [-4320, -1440, -720, -360, -180, -120, -60, -30, 0, 30], recovery: 30, cruise: 60,
    arrival: [240, 120, 45, 15, 0],
  },
};

export function nextDepartureCheck(frequency: CheckFrequency, last: number, covered: boolean) {
  const { departure, recovery } = checkPlans[frequency];
  const fallback = !covered && recovery ? Math.max(-180, last + recovery) : Infinity;
  for (const offset of departure) {
    if (offset > last) return Math.min(offset, fallback);
  }
  return fallback;
}

// One primary request per check through an on-time arrival. A delay, a webhook
// update, pagination or a quota limit can change the actual request count.
export function estimatedRequests(frequency: CheckFrequency, duration: number, mode: CheckMode) {
  if (mode === 'FlightAware') return flightAwareChecks(frequency, duration);
  const covered = mode === 'webhook';
  const approaching = duration - approach;
  const until = Math.min(cruiseStart, approaching);
  let count = 2; // approach and arrival
  let next = nextDepartureCheck(frequency, -Infinity, covered);
  while (next < until) {
    count++;
    next = nextDepartureCheck(frequency, next, covered);
  }
  if (approaching > cruiseStart) count += Math.ceil((approaching - cruiseStart) / checkPlans[frequency].cruise);
  return count;
}
