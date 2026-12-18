import { Temporal } from '@js-temporal/polyfill';
import { airlineCode } from '../../shared/airline';
import { airport } from '../../shared/airports';
import { codes } from '../../shared/data/airlines.json';
import type { Flight, Point, Track } from '../../shared/model';

export const minute = 60_000;
export const day = 1440 * minute;
export const firstArchive = '2023-02-16';
export type Fix = [number, number, number];
export interface Choice extends Track {
  key: string;
  reason: string;
  hex?: string;
  registration?: string;
  callSign?: string;
}

export function km(a: Point, b: Point) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((a[0] - b[0]) * rad) / 2) ** 2 +
    Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(((a[1] - b[1]) * rad) / 2) ** 2;
  return 12_742 * Math.asin(Math.sqrt(Math.min(1, h)));
}

export function coordinates(lat: unknown, lon: unknown) {
  return typeof lat === 'number' && Math.abs(lat) <= 90 && typeof lon === 'number' && Math.abs(lon) <= 180;
}

interface Leg {
  from: Point;
  to: Point;
  direct: number;
  tz: string;
}

export interface Itinerary extends Leg {
  days: string[];
  start: number;
  latest: number;
  end: number;
  departure?: number;
  arrival?: number;
  registration?: string;
  exact?: string;
  regionals?: readonly string[];
  suffix?: string;
}

export function route(f: Flight): Leg | undefined {
  const a = airport(f.from);
  const b = airport(f.divertedTo ?? f.to);
  if (!a || !b) return;
  const from: Point = [a.lat, a.lon];
  const to: Point = [b.lat, b.lon];
  return { from, to, direct: km(from, to), tz: a.tz };
}

// The catalog groups IATA and ICAO designators by carrier. Never guess between aliases.
const carriers: Record<string, number> = codes;
const icao = new Map<number, string | undefined>();
for (const code in carriers) {
  if (!/^[A-Z]{3}$/.test(code)) continue;
  const id = carriers[code];
  icao.set(id, icao.has(id) ? undefined : code);
}

// Some airlines have just an IATA logo, or no entry in the logo catalog.
const designators: Record<string, string> = {
  '9C': 'CQH',
  '9E': 'EDV',
  C5: 'UCA',
  FM: 'CSH',
  G7: 'GJS',
  HD: 'ADO',
  OH: 'JIA',
  OO: 'SKW',
  QK: 'JZA',
  YV: 'ASH',
  YX: 'RPA',
};

function operatorCode(carrier?: string) {
  if (!carrier || carrier.length === 3) return carrier;
  const id = carriers[carrier];
  return icao.has(id) ? icao.get(id) : designators[carrier];
}

// Delta Connection and United Express fly under their own ICAO designators.
// An explicit operating flight on the ticket takes precedence over these partners.
const regionals: Record<string, readonly string[]> = {
  DAL: ['EDV', 'RPA', 'SKW'],
  UAL: ['ASH', 'GJS', 'RPA', 'SKW', 'UCA'],
};

// A ticket date belongs to the origin. Local days can be 23 or 25 hours long.
export function itinerary(f: Flight): Itinerary | undefined {
  const leg = route(f);
  if (!leg) return;
  const local = Temporal.PlainDate.from(f.date);
  const midnight = local.toZonedDateTime(leg.tz).epochMilliseconds;
  const tomorrow = local.add({ days: 1 }).toZonedDateTime(leg.tz).epochMilliseconds;
  const departed = f.takeoff ?? f.actualDeparture ?? f.scheduledTakeoff ?? f.departure;
  const arrived = f.landing ?? f.actualArrival ?? f.scheduledLanding ?? f.arrival;
  const departure = departed ? Date.parse(departed) : undefined;
  const arrival = arrived ? Date.parse(arrived) : undefined;
  if (departure != null && arrival != null && arrival <= departure) return;
  const start = departure == null ? midnight : departure - (f.takeoff ? 10 : 30) * minute;
  const latest =
    departure == null ? tomorrow - 1 : departure + (f.takeoff ? 15 : f.actualDeparture ? 60 : 120) * minute;
  const end =
    arrival == null
      ? latest + Math.min(day, (leg.direct / 600 + 2) * 60 * minute)
      : arrival + (f.landing || f.actualArrival ? 15 : 120) * minute;
  if (!(end > start && end - start <= 2 * day + 2 * 60 * minute)) return;
  const days: string[] = [];
  for (let time = Math.floor(start / day) * day; time <= end; time += day) {
    const date = new Date(time).toISOString().slice(0, 10);
    if (date >= firstArchive) days.push(date);
  }
  const operating = f.operatingNumber?.trim();
  const number = (operating || f.number).toUpperCase().replace(/[\s*-]/g, '');
  const carrier = airlineCode(number);
  const operator = operatorCode(carrier);
  const ident = carrier && number.slice(carrier.length);
  return {
    ...leg,
    days,
    start,
    latest,
    end,
    departure,
    arrival,
    registration: f.registration?.toUpperCase().replace(/[-\s]/g, '') || undefined,
    exact: operator && ident && /^\d[A-Z\d]{0,4}$/.test(ident) ? operator + ident : undefined,
    regionals: operator && !operating ? regionals[operator] : undefined,
    suffix: ident && /^\d{1,4}[A-Z]?$/.test(ident) ? ident : undefined,
  };
}

export function broken(a: Point, b: Point, distance: number) {
  if (a[2] == null || b[2] == null) return false;
  const elapsed = b[2] - a[2];
  return elapsed <= 0 || elapsed > 12 * minute || distance > (elapsed * 1500) / 3_600_000 + 1;
}

// Keep the original fixes, not interpolated coverage over oceans or receiver gaps.
export function observed(paths: Point[][], source: Track['source'], leg?: Leg): Track {
  const segments: Point[][] = [];
  let distance = 0,
    longest = 0;
  for (const path of paths) {
    if (!path.length) continue;
    let begin = 0;
    for (let i = 1; i < path.length; i++) {
      const d = km(path[i - 1], path[i]);
      if (broken(path[i - 1], path[i], d)) {
        segments.push(path.slice(begin, i));
        begin = i;
      } else {
        distance += d;
        longest = Math.max(longest, d);
      }
    }
    segments.push(begin ? path.slice(begin) : path);
  }
  const points = segments[0];
  const complete =
    leg &&
    segments.length === 1 &&
    points.length >= 3 &&
    distance > 1 &&
    longest <= 180 &&
    km(points[0], leg.from) <= 20 &&
    km(points[points.length - 1], leg.to) <= 20 &&
    distance >= leg.direct * 0.9 &&
    distance <= leg.direct * 1.6 + 150;
  return { source, paths: segments, partial: !complete, ...(complete && { distanceKm: distance }) };
}

// Largest-triangle buckets retain turns on the small offline copy. Work in a
// local longitude frame so the antimeridian is not mistaken for a huge turn.
function sample(path: Point[], count: number) {
  if (path.length <= count) return path;
  const out = [path[0]];
  if (count > 2) {
    const step = (path.length - 2) / (count - 2);
    for (let bucket = 0; bucket < count - 2; bucket++) {
      const a = out[out.length - 1];
      const start = Math.floor(bucket * step) + 1;
      const end = Math.floor((bucket + 1) * step) + 1;
      const next = Math.min(path.length, Math.floor((bucket + 2) * step) + 1);
      let x = 0,
        y = 0;
      for (let i = end; i < next; i++) {
        x += ((path[i][1] - a[1] + 540) % 360) - 180;
        y += path[i][0] - a[0];
      }
      let area = -1,
        best = start;
      for (let i = start; i < end; i++) {
        const d = Math.abs(x * (path[i][0] - a[0]) - y * (((path[i][1] - a[1] + 540) % 360) - 180));
        if (d > area) {
          area = d;
          best = i;
        }
      }
      out.push(path[best]);
    }
  }
  out.push(path[path.length - 1]);
  return out;
}

export function compact<T extends Track>(track: T): T {
  let paths = track.paths;
  if (paths.length > 64) {
    const longest = paths
      .slice(1, -1)
      .sort((a, b) => b.length - a.length)
      .slice(0, 62);
    const keep = new Set([paths[0], ...longest, paths[paths.length - 1]]);
    paths = paths.filter((path) => keep.has(path));
  }
  const total = paths.reduce((n, path) => n + path.length, 0);
  const budget = 384 - 2 * paths.length;
  const output: Point[][] = [];
  for (const path of paths) {
    const points = sample(path, 2 + Math.floor((budget * path.length) / total));
    let start = 0;
    let edge: Point | undefined;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i];
      if (Math.abs(b[1] - a[1]) <= 180) continue;
      const lon = a[1] > 0 ? 180 : -180;
      const delta = b[1] - a[1] + 2 * lon;
      const frac = delta ? (lon - a[1]) / delta : 0;
      const lat = a[0] + frac * (b[0] - a[0]);
      const section = points.slice(start, i);
      if (edge) section.unshift(edge);
      section.push([lat, lon]);
      output.push(section);
      edge = [lat, -lon];
      start = i;
    }
    output.push(edge ? [edge, ...points.slice(start)] : points);
  }
  return { ...track, paths: output };
}
