import { start } from '../../shared/journeys';
import type { Flight, Report } from '../../shared/model';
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
  const webhook = started && now < latest + 6 * hour;
  // Reserve a final check, approach, and on long flights two en-route checks.
  const reserve = !number ? 0 : now >= arrival - 45 * minute ? 1 : arrival > departure + 6 * hour ? 4 : 2;
  return { departure, arrival, started, overdue, number, webhook, reserve };
}

// Higher ranks get the last available calls. Milestones are skipped, not
// replayed, after downtime or whenever a webhook already supplied an update.
export function rank(window: Window, last: number, now: number, covered: boolean) {
  if (!window.number || !window.started || window.overdue || now - last < 15 * minute) return 0;
  const { departure, arrival } = window;
  for (const offset of [240, 120, 45, 0]) {
    const due = arrival + offset * minute;
    if (now >= due) return last < due ? 5 : 0;
  }
  if (now >= arrival - 45 * minute) return last < arrival - 45 * minute ? 4 : 0;
  if (!window.webhook) return last < departure + 6 * hour || now - last >= 2 * hour ? 3 : 0;
  if (!covered && now >= departure - 3 * hour && now - last >= hour) return 2;
  for (const offset of [30, -30, -180, -1440, -4320]) {
    const due = departure + offset * minute;
    if (now >= due) return last < due ? (offset < -180 ? 1 : 2) : 0;
  }
  return 0;
}

export function outcome(r: Report, now: number): Flight['outcome'] | undefined {
  if (r.status === 'uncertain' || r.status === 'diverted') return 'review';
  if (r.status === 'canceled') return 'canceled';
  if (r.status === 'arrived' || (r.actualArrival && Date.parse(r.actualArrival) <= now)) return 'flown';
}
