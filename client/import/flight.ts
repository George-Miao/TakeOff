import { airport, localParts, toInstant } from '@shared/airports';
import { flightSchema, type Flight } from '@shared/model';
import { cleanNumber, events, fields, type CsvRow, type EventKey } from '@/import/csv';

export interface Candidate {
  input: CsvRow;
  flight?: Flight;
  excluded?: string;
  errors: string[];
  notices: string[];
}

const dayMs = 86_400_000;
const pairs: [EventKey, EventKey, string][] = [
  ['departure', 'arrival', 'Scheduled gate'],
  ['scheduledTakeoff', 'scheduledLanding', 'Scheduled runway'],
  ['actualDeparture', 'actualArrival', 'Actual gate'],
  ['takeoff', 'landing', 'Actual runway'],
];
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const timestamp = /^(?:(\d{4}-\d{2}-\d{2})[T ])?(\d{1,2}):(\d\d)(?::(\d\d)(?:\.(\d{1,9}))?)?(Z|[+-]\d\d:?\d\d)?$/i;

// Clock-only exports never become actual events. The caller chooses the calendar
// day at the relevant airport, including when an overnight arrival crosses DST.
function instant(parts: RegExpMatchArray, day: string, code: string): string | undefined {
  const [, , hour, minute, second = '00', fraction = '', offset] = parts;
  if (+hour > 23 || +minute > 59 || +second > 59) return;
  const clock = `${hour.padStart(2, '0')}:${minute}:${second}.${fraction.slice(0, 3).padEnd(3, '0')}`;
  if (!offset) return toInstant(day, clock, code);
  const ms = Date.parse(`${day}T${clock}${offset.toUpperCase()}`);
  if (Number.isFinite(ms)) return new Date(ms).toISOString();
}

function parseTimes(candidate: Candidate, flight: Flight) {
  const {
    input: { values },
    errors,
    notices,
  } = candidate;
  const destination = flight.divertedTo ?? flight.to;
  for (const [key, label, end] of events) {
    const text = values[key].trim();
    if (!text) continue;
    const code = end === 'destination' ? destination : flight[end];
    const parts = text.match(timestamp);
    const onlyDate = datePattern.test(text);
    let day = onlyDate ? text : parts?.[1] || flight.date;
    if ((!parts && !onlyDate) || !flightSchema.shape.date.safeParse(day).success) {
      errors.push(`${label}: use YYYY-MM-DD HH:mm, or clear the field if unknown.`);
      continue;
    }
    if (!parts) {
      if (!flight.date && end === 'from') flight.date = day;
      continue;
    }
    let at = instant(parts, day, code);
    if (end !== 'from' && !parts[1]) {
      const anchor =
        end === 'to' ? (flight.departure ?? flight.scheduledTakeoff) : (flight.actualDeparture ?? flight.takeoff);
      if (!anchor) {
        errors.push(`${label}: include the arrival date because there is no matching departure time.`);
        continue;
      }
      // Choose a plausible destination date, not a fixed number of elapsed hours.
      // A date-line crossing can require yesterday or even the day after tomorrow.
      const start = Date.parse(anchor);
      for (let step = 0; at && step < 2; step++) {
        const elapsed = Date.parse(at) - start;
        if (elapsed > 0 && elapsed <= dayMs) break;
        const next = Date.parse(day) + (elapsed <= 0 ? dayMs : -dayMs);
        day = new Date(next).toISOString().slice(0, 10);
        at = instant(parts, day, code);
      }
      if (day !== flight.date)
        notices.push(`${label}: inferred ${day} at ${code}. Check the date before including this row.`);
    }
    if (!at) {
      errors.push(
        `${label}: ${text} is ambiguous or invalid at ${code}. Correct it, include a UTC offset (e.g. 01:30-04:00), or clear the time.`,
      );
      continue;
    }
    flight[key] = at;
    if (end === 'from') {
      const localDay = parts[6] ? localParts(at, code).date : day;
      if (!flight.date) {
        flight.date = localDay;
        if (key === 'actualDeparture' || key === 'takeoff')
          notices.push(`Only an actual departure is available. Check the service date of ${localDay}.`);
      } else if (key === 'departure' && localDay !== flight.date) {
        notices.push(
          `Scheduled departure is on ${localDay} locally. The exported service date is ${flight.date}.`,
        );
      }
    }
  }
  if (!flight.date) errors.push('Enter the original departure date as YYYY-MM-DD.');
  for (const [from, to, label] of pairs) {
    if (flight[from] && flight[to] && Date.parse(flight[to]) <= Date.parse(flight[from])) {
      errors.push(`${label} times are out of order. Check the local dates or clear the incorrect time.`);
    }
  }
}

export function readFlight(input: CsvRow, now: number): Candidate {
  const { values, ownership, broken, source, sourceId, id } = input;
  const candidate: Candidate = { input, errors: [], notices: [] };
  const { errors, notices } = candidate;
  if (broken) {
    candidate.excluded = broken;
    return candidate;
  }
  if (ownership && ownership !== 'mine') {
    candidate.excluded = `Ownership is “${ownership}”. Only personal flights are imported. If this was yours, set Ownership to mine in the CSV.`;
    return candidate;
  }
  if (ownership === '') notices.push('Ownership is missing. Include this only if it was your own flight.');
  if (sourceId && sourceId.length > 130) {
    candidate.excluded = 'Flight ID exceeds 130 characters. Check the ID column in the CSV.';
    return candidate;
  }
  const canceled = values.canceled.trim().toLowerCase();
  if (!/^(?:true|false|yes|no|1|0)?$/.test(canceled)) errors.push('Choose whether this flight was canceled.');
  const flight: Flight = {
    id,
    source,
    sourceId,
    from: '',
    to: '',
    number: cleanNumber(values.number),
    date: values.date.trim(),
    outcome: /^(true|yes|1)$/.test(canceled) ? 'canceled' : 'flown',
  };
  for (const key of ['from', 'to', 'divertedTo'] as const) {
    const code = values[key].trim().toUpperCase();
    if (!code && key === 'divertedTo') continue;
    const field = airport(code);
    if (!field?.tz)
      errors.push(
        `${fields[key]}: ${code ? `unknown airport or time zone “${code}”` : 'missing airport'}. Enter an airport code.`,
      );
    else flight[key] = field.code;
  }
  for (const key of [
    'airline',
    'operatingNumber',
    'aircraft',
    'registration',
    'seat',
    'cabin',
    'notes',
  ] as const) {
    const text = values[key].trim();
    if (text) flight[key] = text;
  }
  if (flight.date && !flightSchema.shape.date.safeParse(flight.date).success)
    errors.push('Use a valid departure date in YYYY-MM-DD format.');
  if (!errors.length) parseTimes(candidate, flight);
  if (errors.length) return candidate;
  const result = flightSchema.safeParse(flight);
  if (!result.success) {
    for (const issue of result.error.issues) {
      const key = issue.path[0] as keyof typeof fields;
      errors.push(`${fields[key] ?? key}: ${issue.message}`);
    }
    return candidate;
  }
  if (flight.outcome !== 'canceled') {
    const today = localParts(new Date(now).toISOString(), flight.from).date;
    const end = flight.actualArrival ?? flight.landing ?? flight.arrival ?? flight.scheduledLanding;
    const start = flight.takeoff ?? flight.actualDeparture ?? flight.departure ?? flight.scheduledTakeoff;
    if (
      flight.date > today ||
      (start && Date.parse(start) > now) ||
      (end ? Date.parse(end) > now : flight.date === today)
    ) {
      flight.outcome = 'planned';
    }
  }
  candidate.flight = flight;
  return candidate;
}
