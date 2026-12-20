import { start } from '../../shared/journeys';
import { defaults, type CheckFrequency, type Flight, type Report } from '../../shared/model';
import { approach, checkPlans, cruiseStart, flightAwareChecks, nextDepartureCheck, type CheckMode } from '../../shared/status-checks';
import { flightNumber } from '../../shared/flight-number';

const minute = 60_000;
const hour = 60 * minute;

export interface Window {
  departure: number;
  arrival: number;
  started: boolean;
  overdue: boolean;
  number?: string;
  webhook: boolean;
  reserve: number;
}

export function timing(f: Flight, report: Report | undefined, now: number): Window {
  const departure = start(f);
  // Date-only trips can depart anywhere in the service day, not at midnight.
  const latest = f.departure || f.actualDeparture || f.takeoff ? departure : departure + 24 * hour;
  const scheduled = f.arrival ? Date.parse(f.arrival) : latest + 24 * hour;
  const eta = report?.arrival ? Date.parse(report.arrival) : scheduled;
  const arrival = Math.min(eta, scheduled + 24 * hour);
  const started = departure <= now + 72 * hour;
  const overdue = now >= Math.max(arrival, scheduled) + 6 * hour;
  const number = flightNumber(f.operatingNumber?.trim() || f.number);
  const webhook = started && now < latest + cruiseStart * minute;
  // Reserve a final check, approach, and on long flights two en-route checks.
  const reserve = !number ? 0 : now >= arrival - approach * minute ? 1 : arrival > departure + cruiseStart * minute ? 4 : 2;
  return { departure, arrival, started, overdue, number, webhook, reserve };
}

// Higher ranks get the last available calls. Milestones are skipped, not
// replayed, after downtime or whenever a webhook already supplied an update.
export function rank(window: Window, last: number, now: number, mode: CheckMode, frequency: CheckFrequency = defaults.checkFrequency) {
  if (!window.number || !window.started || window.overdue) return 0;
  if (mode !== 'FlightAware' && now - last < 15 * minute) return 0;
  const { departure, arrival } = window;
  const plan = checkPlans[frequency];
  for (const offset of plan.arrival) {
    const due = arrival + offset * minute;
    if (now >= due) return last < due ? 5 : 0;
  }
  const elapsed = (now - departure) / minute;
  const previous = (last - departure) / minute;
  if (mode === 'FlightAware') {
    const duration = Math.ceil((arrival - departure) / minute);
    if (flightAwareChecks(frequency, duration, elapsed) <= flightAwareChecks(frequency, duration, previous)) return 0;
    if (now >= arrival - approach * minute) return 4;
    if (elapsed >= 0) return 3;
  } else {
    if (now >= arrival - approach * minute) return last < arrival - approach * minute ? 4 : 0;
    if (!window.webhook) return last < departure + cruiseStart * minute || now - last >= plan.cruise * minute ? 3 : 0;
    if (elapsed < nextDepartureCheck(frequency, previous, mode === 'webhook')) return 0;
  }
  return elapsed < -180 ? 1 : 2;
}

export function outcome(r: Report, now: number): Flight['outcome'] | undefined {
  if (r.status === 'uncertain' || r.status === 'diverted') return 'review';
  if (r.status === 'canceled') return 'canceled';
  if (r.status === 'arrived' || (r.actualArrival && Date.parse(r.actualArrival) <= now)) return 'flown';
}
