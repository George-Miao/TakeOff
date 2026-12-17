import { useEffect, useState } from 'react';
import { airport, localParts } from '@shared/airports';
import type { Flight, Report } from '@shared/model';

const serviceDate = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
const zones = new Map<string, Intl.DateTimeFormat>();

export function dateLabel(date: string) {
  return serviceDate.format(new Date(`${date}T12:00:00Z`));
}

export function parts(iso: string, code: string) {
  if (airport(code)) return localParts(iso, code);
  const utc = new Date(iso).toISOString();
  return { date: utc.slice(0, 10), time: utc.slice(11, 16) };
}

export function today(code: string) {
  const now = new Date();
  if (airport(code)) return localParts(now.toISOString(), code).date;
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function zone(iso: string, code: string) {
  const tz = airport(code)?.tz;
  if (!tz) return 'UTC';
  let formatter = zones.get(tz);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'short' });
    zones.set(tz, formatter);
  }
  return formatter.formatToParts(new Date(iso)).find((part) => part.type === 'timeZoneName')?.value ?? tz;
}

export function stamp(iso: string, code: string) {
  const local = parts(iso, code);
  return `${dateLabel(local.date)} · ${local.time} ${zone(iso, code)}`;
}

export function minutes(from: string, to: string) {
  return Math.round((Date.parse(to) - Date.parse(from)) / 60_000);
}

function duration(value: number) {
  const absolute = Math.abs(value);
  const hours = Math.floor(absolute / 60);
  const mins = absolute % 60;
  if (!hours) return `${mins} min`;
  return mins ? `${hours} h ${mins} min` : `${hours} h`;
}

const hours = new Intl.NumberFormat('en').format;

export function compactDuration(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m}m`;
  return m ? `${hours(h)}h ${m}m` : `${hours(h)}h`;
}

export function age(iso: string, now: number) {
  const elapsed = Math.floor((now - Date.parse(iso)) / 60_000);
  if (elapsed < 1) return 'just now';
  if (elapsed >= 1440) return `${Math.floor(elapsed / 1440)} d ago`;
  return `${duration(elapsed)} ago`;
}

export type Schedule = Omit<Flight, 'id' | 'number' | 'source'>;

// A runway event is never a substitute for a departure or arrival time.
export function timing(flight: Schedule, report: Report | undefined, side: 'departure' | 'arrival') {
  const leaving = side === 'departure';
  const actual = leaving
    ? (flight.actualDeparture ?? report?.actualDeparture)
    : (flight.actualArrival ?? report?.actualArrival);
  const schedule = flight[side];
  const revised = actual ?? report?.[side];
  const code = leaving ? flight.from : flight.to;
  const revisedCode = !leaving && revised ? (flight.divertedTo ?? code) : code;
  // A diversion isn't a late or early arrival at the original airport.
  const status = report?.status;
  const comparable = code === revisedCode && (actual || (
    status !== 'canceled' && status !== 'diverted' && status !== 'uncertain' && flight.outcome !== 'canceled'
  ));
  const change = schedule && revised && comparable ? minutes(schedule, revised) : undefined;
  const unchanged = change === 0 && (actual || status !== 'delayed');
  const trend = unchanged ? 'on-time' : change ? (change > 0 ? 'late' : 'early') : undefined;
  return {
    actual,
    schedule,
    revised,
    code,
    revisedCode,
    best: revised ?? schedule,
    basis: actual ? 'Actual' : revised ? 'Revised' : 'Scheduled',
    change,
    trend,
    difference: unchanged ? 'On time' : change ? `${compactDuration(Math.abs(change))} ${trend}` : undefined,
  };
}

export function useNow() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const update = () => setNow(Date.now());
    const timer = window.setInterval(update, 30_000);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  return now;
}
