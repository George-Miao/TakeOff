import type { AlertEvent, Flight, Report, Settings } from '../../shared/model';

const locations = ['gate', 'arrivalGate', 'terminal', 'arrivalTerminal', 'belt'] as const;
export type Seen = Pick<Report, (typeof locations)[number]> & {
  delay?: number;
  boarding?: boolean;
  takeoff?: boolean;
  landing?: boolean;
  cancellation?: 'uncertain' | 'canceled';
  diverted?: boolean;
};

// Record observations even when an event is disabled or the trip is muted.
// A partial update omitting a field does not undo its last assignment.
export function changes(seen: Seen, f: Flight, r: Report, settings: Settings): boolean {
  let notify = false;
  function changed(event: AlertEvent) {
    if (!f.muted && settings.events.includes(event)) notify = true;
  }

  if (r.status === 'canceled' || r.status === 'uncertain') {
    if (seen.cancellation !== r.status) changed('canceled');
    seen.cancellation = r.status;
    return notify;
  }
  if (r.status === 'diverted') {
    if (!seen.diverted) changed('diverted');
    seen.diverted = true;
    return notify;
  }
  for (const key of locations) {
    const next = r[key];
    if (!next || next === seen[key]) continue;
    if (key === 'terminal' || key === 'arrivalTerminal') {
      if (seen[key]) changed('terminal');
    } else {
      changed(key === 'belt' ? 'baggage' : 'gate');
    }
    seen[key] = next;
  }

  if (!seen.boarding && r.status === 'boarding') {
    changed('boarding');
    seen.boarding = true;
  }
  if (!seen.takeoff && (r.status === 'airborne' || (r.takeoff && Date.parse(r.takeoff) <= Date.now()))) {
    changed('takeoff');
    seen.takeoff = true;
  }
  if (!seen.landing && (r.status === 'landed' || (r.landing && Date.parse(r.landing) <= Date.now()))) {
    changed('landing');
    seen.landing = true;
  }

  let minutes = -Infinity;
  for (const key of ['departure', 'arrival'] as const) {
    const revised = key === 'departure' ? (r.actualDeparture ?? r.departure) : (r.actualArrival ?? r.arrival);
    const planned = f[key];
    if (planned && revised)
      minutes = Math.max(minutes, Math.floor((Date.parse(revised) - Date.parse(planned)) / 60_000));
  }
  if (minutes >= (seen.delay ?? 0) + settings.delayMinutes) {
    changed('delay');
    seen.delay = minutes;
  }
  return notify;
}
