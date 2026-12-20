import { Temporal } from '@js-temporal/polyfill';
import { z } from 'zod';
import { airport } from '../../../shared/airports';
import type { Flight, Match, Point, Report, Status } from '../../../shared/model';
import { flightNumber } from '../../../shared/flight-number';

const statuses: Record<string, Status> = {
  Unknown: 'unknown',
  Expected: 'scheduled',
  EnRoute: 'airborne',
  CheckIn: 'scheduled',
  Boarding: 'boarding',
  GateClosed: 'scheduled',
  Departed: 'departed',
  Delayed: 'delayed',
  Approaching: 'airborne',
  Arrived: 'arrived',
  Canceled: 'canceled',
  Diverted: 'diverted',
  CanceledUncertain: 'uncertain',
};

const text = z
  .string()
  .trim()
  .max(130)
  .nullish()
  .transform((s) => s || undefined);
const time = z.object({ local: text, utc: text }).nullish();
const movement = z.object({
  airport: z.object({ iata: text, icao: text, timeZone: text }).nullish(),
  scheduledTime: time,
  revisedTime: time,
  runwayTime: time,
  terminal: text,
  gate: text,
  baggageBelt: text,
  quality: z.array(z.string()).nullish(),
});
const item = z.object({
  number: z.string().max(16),
  status: text,
  lastUpdatedUtc: text,
  departure: movement.nullish(),
  arrival: movement.nullish(),
  callSign: text,
  airline: z.object({ name: text, iata: text, icao: text }).nullish(),
  aircraft: z.object({ model: text, reg: text, modeS: text }).nullish(),
  location: z.unknown().optional(),
});
const location = z.object({
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  reportedAtUtc: text,
});
type Item = z.infer<typeof item>;
type Movement = z.infer<typeof movement>;
type Time = z.infer<typeof time>;

// Responses use both ISO timestamps and minute-resolution "2026-02-20 17:15Z".
// A zone-less value is UTC only in a UTC field. Never use the host's time zone.
function instant(value?: string, zone = 'UTC'): string | undefined {
  if (!value || !/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/.test(value)) return;
  try {
    const t = /(?:Z|[+-]\d\d:?\d\d)$/i.test(value)
      ? Temporal.Instant.from(value)
      : Temporal.PlainDateTime.from(value).toZonedDateTime(zone, { disambiguation: 'reject' });
    return new Date(t.epochMilliseconds).toISOString();
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
  }
}

function timestamp(value: Time, end: Movement, code: string) {
  const utc = instant(value?.utc);
  if (utc || !value?.local) return utc;
  const zone = end.airport?.timeZone ?? airport(code)?.tz;
  if (zone || /(?:Z|[+-]\d\d:?\d\d)$/i.test(value.local)) return instant(value.local, zone);
}

function serviceDate(end: Movement, code: string, scheduled?: string) {
  const local = end.scheduledTime?.local;
  if (local && instant(local)) return local.slice(0, 10);
  const zone = end.airport?.timeZone ?? airport(code)?.tz;
  if (scheduled && zone) {
    try {
      return Temporal.Instant.from(scheduled).toZonedDateTimeISO(zone).toPlainDate().toString();
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
    }
  }
}

function airportCode(end: Movement, expected?: string, implicitOrigin = false) {
  const iata = end.airport?.iata?.toUpperCase();
  const icao = end.airport?.icao?.toUpperCase();
  // In FIDS withLeg=true, the queried airport is omitted from its own movement.
  if (implicitOrigin && !iata && !icao) return expected;
  if (expected && expected !== iata && expected !== icao) return;
  if (iata && /^[A-Z0-9]{3}$/.test(iata)) return iata;
  if (icao && /^[A-Z0-9]{4}$/.test(icao)) return icao;
}

// A codeshare flag is not a link to a particular operator. Only the airline's
// actual IATA/ICAO designators provide evidence for a second spelling.
function sameNumber(actual: string, requested: string, airline: Item['airline']) {
  if (actual === requested) return true;
  const iata = airline?.iata?.toUpperCase();
  const icao = airline?.icao?.toUpperCase();
  if (!iata || !icao) return false;
  return (
    (actual.startsWith(iata) && requested === icao + actual.slice(iata.length)) ||
    (actual.startsWith(icao) && requested === iata + actual.slice(icao.length))
  );
}

function position(input: unknown, now: number): Point | undefined {
  if (!input) return;
  const parsed = location.safeParse(input);
  if (!parsed.success) return;
  const { lat, lon, reportedAtUtc } = parsed.data;
  const at = instant(reportedAtUtc);
  if (!at) return;
  const timestamp = Date.parse(at);
  if (timestamp <= now) return [lat, lon, timestamp];
}

function observedRunway(end: Movement, code: string, completed: boolean, at: string) {
  if (!completed || !end.quality?.includes('Live') || end.quality.includes('Approximate')) return;
  const runway = timestamp(end.runwayTime, end, code);
  if (runway && runway <= at) return runway;
}

function terminalSource(row: Item, end: Movement) {
  if (!end.terminal || end.quality?.includes('Approximate')) return;
  if (!end.quality || end.quality.includes('Live')) return 'live';
  if (row.status === 'Expected' && end.quality.includes('Basic')) return 'scheduled';
}

function observation(
  row: Item,
  dep: Movement,
  arr: Movement,
  from: string,
  to: string,
  at: string,
  now: number,
): Report {
  const status = row.status && Object.hasOwn(statuses, row.status) ? statuses[row.status] : 'unknown';
  const departure = timestamp(dep.revisedTime, dep, from);
  const arrival = timestamp(arr.revisedTime, arr, to);
  const takeoff = observedRunway(
    dep,
    from,
    status === 'departed' || status === 'airborne' || status === 'arrived',
    at,
  );
  const landing = observedRunway(arr, to, status === 'arrived', at);
  // Revised time can be an estimate or a runway event. Only a distinct, elapsed
  // gate time corroborated by the corresponding live runway event is an actual.
  const actualDeparture = departure && takeoff && departure < takeoff ? departure : undefined;
  const actualArrival = arrival && landing && arrival > landing && arrival <= at ? arrival : undefined;
  const hex = row.aircraft?.modeS;
  return {
    source: 'AeroDataBox',
    at,
    fetched: new Date(now).toISOString(),
    validUntil: new Date(now + 6 * 3_600_000).toISOString(),
    status,
    departure,
    arrival,
    takeoff,
    landing,
    actualDeparture,
    actualArrival,
    gate: dep.gate,
    arrivalGate: arr.gate,
    belt: arr.baggageBelt,
    aircraft: row.aircraft?.model,
    registration: row.aircraft?.reg,
    callSign: row.callSign,
    hex: hex && /^[a-f\d]{6}$/i.test(hex) ? hex.toLowerCase() : undefined,
    position: position(row.location, now),
    context:
      row.status === 'GateClosed'
        ? 'Gate closed'
        : status === 'uncertain'
          ? 'Possible cancellation, not confirmed'
          : undefined,
  };
}

type Filter = { number?: string; date?: string; from?: string; to?: string };

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function matches(rows: unknown[], filter: Filter, now: number): Match[] {
  const board = !filter.number;
  const notification = !filter.date;
  const result: Match[] = [];
  let readable = false;
  for (const raw of rows) {
    // A large hub can list thousands of departures for other destinations.
    if (board && object(raw) && object(raw.arrival) && object(raw.arrival.airport)) {
      const { iata, icao } = raw.arrival.airport;
      if (typeof iata === 'string' || typeof icao === 'string') {
        readable = true;
        if (
          !(typeof iata === 'string' && iata.trim().toUpperCase() === filter.to) &&
          !(typeof icao === 'string' && icao.trim().toUpperCase() === filter.to)
        )
          continue;
      }
    }
    const parsed = item.safeParse(raw);
    if (!parsed.success) continue;
    readable = true;
    const row = parsed.data;
    const dep = row.departure;
    const arr = row.arrival;
    if (!dep || !arr) continue;
    const to = airportCode(arr, filter.to);
    if (!to) continue;
    const from = airportCode(dep, filter.from, board);
    if (!from) continue;
    const number = flightNumber(row.number);
    if (!number || (filter.number && !sameNumber(number, filter.number, row.airline))) continue;
    const departure = timestamp(dep.scheduledTime, dep, from);
    // Only the number endpoint explicitly scopes missing schedules to a departure
    // day. FIDS also returns flights revised into the interval from adjacent days.
    const date = serviceDate(dep, from, departure) ?? (board ? undefined : filter.date);
    if (!date || (filter.date && date !== filter.date)) continue;
    const updated = instant(row.lastUpdatedUtc);
    if (notification && (!updated || !row.status || !Object.hasOwn(statuses, row.status))) continue;
    if (row.lastUpdatedUtc && (!updated || Date.parse(updated) > now + 60_000)) continue;
    const at = updated ?? new Date(now).toISOString();
    const report = observation(row, dep, arr, from, to, at, now);
    const departureSource = terminalSource(row, dep);
    const arrivalSource = terminalSource(row, arr);
    if (departureSource === 'live') report.terminal = dep.terminal;
    if (arrivalSource === 'live') report.arrivalTerminal = arr.terminal;
    result.push({
      flight: {
        id: crypto.randomUUID(),
        source: 'aerodatabox',
        outcome: 'planned',
        date,
        from,
        to,
        number: filter.number ?? number,
        airline: row.airline?.name,
        departure,
        arrival: timestamp(arr.scheduledTime, arr, to),
        departureTerminal: departureSource === 'scheduled' ? dep.terminal : undefined,
        arrivalTerminal: arrivalSource === 'scheduled' ? arr.terminal : undefined,
        aircraft: row.aircraft?.model,
        registration: row.aircraft?.reg,
      },
      report,
    });
  }
  if (rows.length && !readable && !notification) throw new Error('Search returned invalid flight data.');
  return result;
}

export function flights(input: unknown, filter: Filter, now: number): Match[] {
  if (input === undefined) return []; // HTTP 204
  if (!filter.number) {
    if (!input || typeof input !== 'object' || !('departures' in input))
      throw new Error('Search returned an invalid departure board.');
    if (input.departures === null) return [];
    input = input.departures;
  }
  if (!Array.isArray(input)) throw new Error('Search returned an invalid flight list.');
  return matches(input, filter, now);
}

export function distinct(candidates: Match[]) {
  // Adjacent time windows can share noon, or contain the same delayed flight.
  const legs = new Map<string, Match>();
  for (const match of candidates) {
    const f = match.flight;
    const key = `${f.date}/${f.from}/${f.to}/${f.number}/${f.departure ?? f.arrival}`;
    const prior = legs.get(key);
    if (!prior || (prior.report?.at ?? '') <= (match.report?.at ?? '')) legs.set(key, match);
  }
  return [...legs.values()].sort((a, b) => (a.flight.departure ?? '~').localeCompare(b.flight.departure ?? '~'));
}

export function reportFor(candidates: Match[], saved: Flight) {
  if (candidates.length > 1) {
    for (const field of ['departure', 'arrival'] as const) {
      const scheduled = saved[field];
      if (!scheduled) continue;
      const time = Date.parse(scheduled);
      const exact = candidates.filter(({ flight }) => flight[field] && Date.parse(flight[field]) === time);
      if (exact.length === 1) return exact[0].report;
      if (exact.length) candidates = exact;
    }
    throw new Error('Multiple AeroDataBox legs match. Check the scheduled departure and operating number.');
  }
  return candidates[0]?.report;
}

export function matchingReport(f: Flight, number: string, items: Match[]): Report | undefined {
  const from = airport(f.from)?.code ?? f.from;
  const to = airport(f.to)?.code ?? f.to;
  // An alert contains *only* modified flights. Even one candidate can be
  // another daily occurrence, so reject a known different scheduled time.
  const exact = items.filter(
    ({ flight: leg, report }) =>
      report?.source === 'AeroDataBox' &&
      flightNumber(leg.number) === number &&
      leg.date === f.date &&
      (airport(leg.from)?.code ?? leg.from) === from &&
      (airport(leg.to)?.code ?? leg.to) === to &&
      (!f.departure || !leg.departure || Date.parse(leg.departure) === Date.parse(f.departure)),
  );
  try {
    return reportFor(exact, f);
  } catch {
    // A number webhook cannot disambiguate multiple matching legs.
    return;
  }
}

const notification = z.object({
  id: z.guid(),
  timestampUtc: z.string(),
  deliveryAttempt: z.object({
    seqNo: z.int().nonnegative(),
    costCredits: z.int().nonnegative(),
    timestampUtc: z.string(),
  }),
  subscription: z.object({
    id: z.guid(),
    subject: z.object({ type: z.literal('FlightByNumber'), id: z.string().max(16) }),
  }),
  flights: z.array(z.unknown()),
});

export function webhook(input: unknown, now: number): Match[] {
  const parsed = notification.safeParse(input);
  if (!parsed.success) return [];
  const event = parsed.data;
  const number = flightNumber(event.subscription.subject.id);
  const generated = instant(event.timestampUtc);
  const attempted = instant(event.deliveryAttempt.timestampUtc);
  if (
    !number ||
    !generated ||
    !attempted ||
    Date.parse(generated) > now + 60_000 ||
    Date.parse(attempted) > now + 60_000
  )
    return [];
  return distinct(matches(event.flights, { number }, now));
}
