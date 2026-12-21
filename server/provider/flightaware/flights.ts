import { Temporal } from '@js-temporal/polyfill';
import { airport } from '../../../shared/airports';
import type { Flight, Match, Report, Search, Status } from '../../../shared/model';
import { field, record } from '../feeds';
import { flightNumber } from '../../../shared/flight-number';

type Row = Record<string, unknown>;

function text(input: unknown) {
  const value = field(input);
  if (value && value.length <= 130) return value;
}

function code(input: unknown) {
  const value = text(input)?.toUpperCase();
  if (value && /^[A-Z0-9]{3,4}$/.test(value)) return airport(value)?.code ?? value;
}

function endpoint(row: Row, name: 'origin' | 'destination') {
  const end = row[name];
  if (record(end)) return code(end.code_iata) ?? code(end.code_icao) ?? code(end.code);
  return code(row[`${name}_iata`]) ?? code(row[`${name}_icao`]) ?? code(end);
}

function ident(input: unknown) {
  const value = text(input);
  if (value) return flightNumber(value);
}

function numbers(row: Row, requested: string | undefined, scheduled: boolean) {
  const bare = text(row.flight_number);
  function operator(input: unknown) {
    const carrier = text(input);
    if (carrier && bare) return flightNumber(carrier + bare);
  }
  const listed = [
    ident(row.ident_iata) ?? operator(row.operator_iata),
    ident(row.ident_icao) ?? operator(row.operator_icao),
    ident(row.ident) ?? operator(row.operator),
  ];
  const primary = listed.find(Boolean);
  if (!primary) return;

  // Schedules list a ticketed number per row. Live results instead list the
  // operator once, with its marketing numbers in the codeshare arrays.
  if (scheduled) {
    const actual = [ident(row.actual_ident_iata), ident(row.actual_ident_icao), ident(row.actual_ident)];
    if (requested && actual.includes(requested)) return { number: requested };
    if (requested && !listed.includes(requested)) return;
    const operatingNumber = actual.find(Boolean);
    return {
      number: requested ?? primary,
      operatingNumber: operatingNumber && !listed.includes(operatingNumber) ? operatingNumber : undefined,
    };
  }
  if (!requested || listed.includes(requested)) return { number: requested ?? primary };
  for (const shares of [row.codeshares_iata, row.codeshares]) {
    if (Array.isArray(shares) && shares.some((share) => ident(share) === requested))
      return { number: requested, operatingNumber: primary };
  }
}

function instant(input: unknown) {
  if (typeof input !== 'string') return;
  try {
    return Temporal.Instant.from(input).toString({ smallestUnit: 'millisecond' });
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
  }
}

function serviceDay(start: string, from: string, origin: unknown) {
  const zone = airport(from)?.tz ?? (record(origin) ? text(origin.timezone) : undefined);
  if (!zone) return;
  try {
    return Temporal.Instant.from(start).toZonedDateTimeISO(zone).toPlainDate().toString();
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
  }
}

function status(row: Row, report: Report): Status {
  const summary = text(row.status) ?? '';
  if (row.diverted === true || /\bdiverted\b/i.test(summary)) return 'diverted';
  if (/^cancell?ed\b/i.test(summary)) return 'canceled';
  // FlightAware also sets cancelled when tracking stops for other reasons.
  if (row.cancelled === true) return 'uncertain';
  if (report.actualArrival || /^arrived\b/i.test(summary)) return 'arrived';
  if (report.landing || /^landed\b/i.test(summary)) return 'landed';
  if (report.takeoff || /^(?:en[ -]?route|airborne)\b/i.test(summary)) return 'airborne';
  if (report.actualDeparture || /^(?:departed|taxiing)\b/i.test(summary)) return 'departed';
  if (/^boarding\b/i.test(summary)) return 'boarding';
  if (/\bdelayed\b/i.test(summary)) return 'delayed';
  if (/^scheduled\b/i.test(summary)) return 'scheduled';
  return 'unknown';
}

function observation(row: Row, now: number): Report {
  const at = new Date(now).toISOString();
  function actual(value: unknown) {
    const time = instant(value);
    if (time && time <= at) return time;
  }
  const actualDeparture = actual(row.actual_out);
  const actualArrival = actual(row.actual_in);
  const report: Report = {
    source: 'FlightAware',
    at,
    fetched: at,
    validUntil: new Date(now + 6 * 3_600_000).toISOString(),
    departure: actualDeparture ?? instant(row.estimated_out),
    arrival: actualArrival ?? instant(row.estimated_in),
    actualDeparture,
    actualArrival,
    takeoff: actual(row.actual_off),
    landing: actual(row.actual_on),
    gate: text(row.gate_origin),
    terminal: text(row.terminal_origin),
    arrivalGate: text(row.gate_destination),
    arrivalTerminal: text(row.terminal_destination),
    belt: text(row.baggage_claim),
    aircraft: text(row.aircraft_type),
    registration: text(row.registration),
    callSign: text(row.atc_ident) ?? text(row.ident_icao) ?? text(row.ident),
  };
  report.status = status(row, report);
  return report;
}

export function matches(rows: unknown[], query: Search, now: number, scheduled: boolean): Match[] {
  const requested = 'number' in query ? flightNumber(query.number) : undefined;
  if ('number' in query && !requested) return [];
  const origin = 'from' in query ? code(query.from) : undefined;
  const destination = 'to' in query ? code(query.to) : undefined;
  const legs = new Map<string, Match>();
  for (const row of rows) {
    if (!record(row) || row.blocked || row.position_only) continue;
    const from = endpoint(row, 'origin');
    const to = endpoint(row, 'destination');
    if (!from || !to || from === to || (!requested && (from !== origin || to !== destination))) continue;
    const designators = numbers(row, requested, scheduled);
    if (!designators) continue;
    const departure = instant(row.scheduled_out);
    const scheduledTakeoff = scheduled ? undefined : instant(row.scheduled_off);
    const start = departure ?? scheduledTakeoff;
    if (!start || serviceDay(start, from, row.origin) !== query.date) continue;
    const arrival = instant(row.scheduled_in);
    // Preserve distinct provider legs even if their published times coincide.
    const key = `${designators.number}/${designators.operatingNumber ?? ''}/${from}/${to}/${start}/${arrival}/${text(row.fa_flight_id) ?? ''}`;
    if (legs.has(key)) continue;
    const flight: Flight = {
      id: crypto.randomUUID(),
      source: 'flightaware',
      outcome: 'planned',
      date: query.date,
      from,
      to,
      ...designators,
      departure,
      arrival,
      scheduledTakeoff,
      scheduledLanding: scheduled ? undefined : instant(row.scheduled_on),
    };
    if (scheduled) {
      flight.aircraft = text(row.aircraft_type);
      flight.departureTerminal = text(row.terminal_origin);
      flight.arrivalTerminal = text(row.terminal_destination);
      legs.set(key, { flight });
    } else {
      legs.set(key, { flight, report: observation(row, now) });
    }
  }
  return [...legs.values()].sort(({ flight: a }, { flight: b }) =>
    (a.departure ?? a.scheduledTakeoff!).localeCompare(b.departure ?? b.scheduledTakeoff!),
  );
}

export function reportFor(items: Match[], saved: Flight): Report | undefined {
  const operator = saved.operatingNumber?.trim();
  const number = flightNumber(operator || saved.number);
  if (!number) return;
  const from = code(saved.from);
  const to = code(saved.to);
  let candidates = items.filter(
    ({ flight, report }) =>
      report?.source === 'FlightAware' &&
      flight.date === saved.date &&
      flight.from === from &&
      flight.to === to &&
      (operator ? flight.operatingNumber ?? flight.number : flight.number) === number,
  );
  for (const field of ['departure', 'scheduledTakeoff', 'arrival', 'scheduledLanding'] as const) {
    const savedTime = saved[field];
    if (!savedTime || !candidates.some(({ flight }) => flight[field])) continue;
    const time = Date.parse(savedTime);
    candidates = candidates.filter(({ flight }) => flight[field] && Date.parse(flight[field]) === time);
    if (candidates.length <= 1) return candidates[0]?.report;
  }
  if (candidates.length > 1)
    throw new Error('Multiple FlightAware legs match. Check the scheduled departure and operating number.');
  return candidates[0]?.report;
}
