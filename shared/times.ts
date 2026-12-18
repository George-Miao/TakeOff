import type { Flight } from './model';

export const timePairs = [
  ['departure', 'arrival', 'Scheduled gate'],
  ['scheduledTakeoff', 'scheduledLanding', 'Scheduled runway'],
  ['actualDeparture', 'actualArrival', 'Actual gate'],
  ['takeoff', 'landing', 'Actual runway'],
] as const;

export function outOfOrder(flight: Flight) {
  return timePairs.find(([from, to]) => {
    const start = flight[from];
    const end = flight[to];
    return start && end && Date.parse(start) >= Date.parse(end);
  });
}
