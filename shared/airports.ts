import { Temporal } from '@js-temporal/polyfill';
import { geoDistance } from 'd3-geo';
import data from './data/airports.json';

export type Airport = {
  code: string;
  name: string;
  city: string;
  country: string;
  lat: number;
  lon: number;
  tz: string;
};

type Row = [
  code: string,
  icao: string,
  name: string,
  city: string,
  country: string,
  lat: number,
  lon: number,
  zone: number,
];
const rows = data.rows as Row[];
const aliases: Record<string, string[]> = data.aliases;

function indexCodes() {
  const codes = new Map<string, Airport>();
  for (const [code, icao, name, city, country, lat, lon, zone] of rows) {
    const entry = { code, name, city, country, lat, lon, tz: data.zones[zone] };
    codes.set(code, entry);
    if (icao) codes.set(icao, entry);
  }
  return codes;
}

let codes: Map<string, Airport> | undefined;

export function airport(code: string): Airport | undefined {
  return (codes ??= indexCodes()).get(code.trim().toUpperCase());
}

function fold(text: string) {
  return text
    .toUpperCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}]/gu, '');
}

type SearchEntry = {
  code: string;
  icao: string;
  city: string;
  name: string;
  metro?: string;
  metroCity?: string;
  alternate?: string;
};

// Build the text index only on the first search, not for maps and scheduled server jobs.
function indexNames(): SearchEntry[] {
  return rows.map(([code, icao, name, city]) => {
    const alias = aliases[code];
    return {
      code,
      icao,
      city: fold(city),
      name: fold(name),
      metro: alias?.[0],
      metroCity: alias && fold(alias[1]),
      alternate: alias && fold(alias[2]),
    };
  });
}

let names: SearchEntry[] | undefined;

export function findAirports(term: string): Airport[] {
  const query = fold(term);
  if (!query) return [];
  const results: Airport[][] = [[], [], [], [], [], []];
  const limit = 16;
  names ??= indexNames();
  for (const entry of names) {
    const { code, icao, city, name, metro, metroCity, alternate } = entry;
    let rank: number;
    if (code === query || icao === query) rank = 0;
    else if (metro === query || metroCity === query || city === query) rank = 1;
    else if (code.startsWith(query)) rank = 2;
    else if (city.startsWith(query) || metroCity?.startsWith(query)) rank = 3;
    else if (name.startsWith(query) || alternate?.startsWith(query) || icao.startsWith(query)) rank = 4;
    else if (name.includes(query) || city.includes(query) || alternate?.includes(query)) rank = 5;
    else continue;
    if (results[rank].length < limit) results[rank].push(airport(code)!);
  }
  return results.flat().slice(0, limit);
}

export function toInstant(day: string, clock: string, code: string): string | undefined {
  const zone = airport(code)?.tz;
  if (!zone || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d{1,2}:\d{2}(?::[0-5]\d(?:\.\d{1,3})?)?$/.test(clock))
    return;
  const time = clock[1] === ':' ? `0${clock}` : clock;
  try {
    const wall = Temporal.PlainDateTime.from(`${day}T${time}`);
    return wall
      .toZonedDateTime(zone, { disambiguation: 'reject' })
      .toInstant()
      .toString({ smallestUnit: 'millisecond' });
  } catch (error) {
    if (error instanceof RangeError) return;
    throw error;
  }
}

export function localParts(iso: string, code: string): { date: string; time: string } {
  // The editor explicitly labels times at unlisted historical airports as UTC.
  const local = Temporal.Instant.from(iso).toZonedDateTimeISO(airport(code)?.tz ?? 'UTC');
  return { date: local.toPlainDate().toString(), time: local.toPlainTime().toString({ smallestUnit: 'minute' }) };
}

export function distanceKm(from: string, to: string): number | undefined {
  const a = airport(from);
  const b = airport(to);
  if (!a || !b) return;
  return geoDistance([a.lon, a.lat], [b.lon, b.lat]) * 6371.0088;
}
