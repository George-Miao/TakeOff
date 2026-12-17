import { Temporal } from '@js-temporal/polyfill';
import { localParts, toInstant } from '../../shared/airports';
import type { Report, Status } from '../../shared/model';
import {
  booked,
  FeedError,
  field,
  interval,
  localTime,
  movement,
  numberOf,
  observation,
  parseJson,
  record,
  zoned,
  type Board,
  type Download,
} from './feeds';

const statuses: Record<string, Status> = {
  OnTime: 'scheduled',
  Delayed: 'delayed',
  LateArrival: 'delayed',
  PostponedTomorrow: 'delayed',
  Cancelled: 'canceled',
  Canceled: 'canceled',
  FinalCall: 'boarding',
  NowBoarding: 'boarding',
  Boarding: 'boarding',
  LeftGate: 'departed',
  Departed: 'departed',
  InAir: 'airborne',
  Takeoff: 'airborne',
  Landed: 'landed',
  Arrived: 'arrived',
  BaggageAvailable: 'arrived',
  Diverted: 'diverted',
  DestinationChanged: 'diverted',
  Indefinite: 'uncertain',
};

// ODPT FlightInformation uses airport-local clocks, not dated schedule objects. Only
// resolve a revised clock against the matched event, never the server's calendar day.
function clock(value: unknown, day: string, code: string, scheduled?: string) {
  const text = field(value);
  if (!text) return;
  const parts = /^(\d{1,2})(:\d\d(?::\d\d)?)$/.exec(text);
  if (!parts) return localTime(text, code);
  const hour = Number(parts[1]);
  if (hour > 47) return;
  const time = `${hour % 24}${parts[2]}`;
  let shift = hour >= 24 ? 1 : 0;
  if (scheduled && !shift) {
    const sameDay = toInstant(day, time, code);
    if (!sameDay) return;
    const diff = Date.parse(sameDay) - Date.parse(scheduled);
    if (Math.abs(diff) === 43_200_000) return;
    if (diff < -43_200_000) shift = 1;
    else if (diff > 43_200_000) shift = -1;
    else return sameDay;
  }
  if (shift) day = Temporal.PlainDate.from(day).add({ days: shift }).toString();
  return toInstant(day, time, code);
}

export async function odpt(
  download: Download,
  key: string,
  operator: string,
  event: 'Arrival' | 'Departure',
): Promise<Board> {
  const type = `odpt:FlightInformation${event}`;
  const url = new URL(`https://api.odpt.org/api/v4/${type}`);
  url.searchParams.set('odpt:operator', `odpt.Operator:${operator}`);
  url.searchParams.set('acl:consumerKey', key);
  const { text, fetched } = await download(url.href);
  const rows = parseJson(text);
  if (!Array.isArray(rows) || !rows.every(record)) throw new FeedError('Invalid flight information response');
  const arrival = event === 'Arrival';
  let refreshMs = Infinity;
  let retained = 0;
  for (const row of rows) {
    if (row['@type'] !== type || row['odpt:operator'] !== `odpt.Operator:${operator}`) continue;
    const seconds = Number(row['odpt:frequency']);
    const frequency = Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : interval.ODPT;
    refreshMs = Math.min(refreshMs, frequency);
    const at = zoned(row['dc:date']);
    const valid = zoned(row['dct:valid']);
    if (at === undefined || valid === undefined || at > fetched || valid <= fetched) continue;
    rows[retained++] = row;
  }
  rows.length = retained;
  if (!Number.isFinite(refreshMs)) refreshMs = interval.ODPT;
  return {
    refreshMs,
    lookup(leg) {
      const code = arrival ? leg.to : leg.from;
      let result: Report | undefined;
      for (const row of rows) {
        if (
          row[arrival ? 'odpt:originAirport' : 'odpt:departureAirport'] !== `odpt.Airport:${leg.from}` ||
          row[arrival ? 'odpt:arrivalAirport' : 'odpt:destinationAirport'] !== `odpt.Airport:${leg.to}`
        )
          continue;
        const numbers = row['odpt:flightNumber'];
        if (!Array.isArray(numbers) || !numbers.some((n) => leg.numbers.includes(numberOf(n) ?? ''))) continue;
        const at = zoned(row['dc:date'])!;
        const valid = zoned(row['dct:valid'])!;
        const day = localParts(new Date(at).toISOString(), code).date;
        const scheduled = clock(row[`odpt:scheduled${event}Time`], day, code);
        if (!scheduled || !booked(leg, arrival, scheduled)) continue;
        if (result) return;
        const state = field(row['odpt:flightStatus'])
          ?.replace(/^odpt\.FlightStatus:/, '')
          .split('.')
          .at(-1);
        const terminal = field(row[arrival ? 'odpt:arrivalAirportTerminal' : 'odpt:departureAirportTerminal']);
        const actual = clock(row[`odpt:actual${event}Time`], day, code, scheduled);
        const status = state && Object.hasOwn(statuses, state) ? statuses[state] : undefined;
        result = movement(observation('ODPT', fetched, at, Math.min(valid, fetched + refreshMs)), arrival, {
          scheduled,
          actual,
          status: status ?? (actual ? (arrival ? 'arrived' : 'departed') : undefined),
          estimate: clock(row[`odpt:estimated${event}Time`], day, code, scheduled),
          gate: field(row[arrival ? 'odpt:arrivalGate' : 'odpt:departureGate']),
          terminal: terminal?.replace(`odpt.AirportTerminal:${code}.`, ''),
          belt: field(row['odpt:baggageClaim']),
          aircraft: field(row['odpt:aircraftType']),
        });
      }
      return result;
    },
  };
}
