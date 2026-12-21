import type { Database } from 'bun:sqlite';
import { Temporal } from '@js-temporal/polyfill';
import { z } from 'zod';
import { airport } from '../../../shared/airports';
import type { Flight, Match, Report, Search } from '../../../shared/model';
import { distinct, flights, reportFor, webhook } from './flights';
import { flightNumber } from '../../../shared/flight-number';
import { statusUnits } from '../../../shared/status-checks';
import { createRapid, type Connection } from './rapid';

const hour = 3_600_000;
const day = z.iso.date();
const code = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{3,4}$/);
const query = z.union([
  z.strictObject({ date: day, number: z.string().max(16) }),
  z.strictObject({ date: day, from: code, to: code }),
]);
const subscription = z.object({ id: z.guid() });
const balance = z.object({ creditsRemaining: z.int().nonnegative() });

function numberFor(value: string) {
  const number = flightNumber(value);
  if (!number) throw new Error('Enter an IATA or ICAO flight number, such as KL1395.');
  return number;
}

function bounds(date: string, origin: string) {
  const local = Temporal.PlainDate.from(date);
  const zone = airport(origin)?.tz;
  const points = [
    local.toPlainDateTime(),
    local.toPlainDateTime('12:00'),
    local.add({ days: 1 }).toPlainDateTime(),
  ];
  // Use contiguous midnight-to-midnight local ranges. On a fall-back day, a
  // half-day may exceed the 12 elapsed hours allowed on Basic and Pro.
  if (zone) {
    for (let i = 1; i >= 0; i--) {
      const start = points[i].toZonedDateTime(zone, { disambiguation: 'earlier' });
      const end = points[i + 1].toZonedDateTime(zone, { disambiguation: 'later' });
      if (end.epochMilliseconds - start.epochMilliseconds > 12 * hour) {
        points.splice(i + 1, 0, points[i].add({ hours: 6 }));
      }
    }
  }
  return points.map((point) => point.toString({ smallestUnit: 'minute' }));
}

function isLive(flight: Flight, now: number) {
  const start = flight.departure
    ? Date.parse(flight.departure)
    : Temporal.PlainDate.from(flight.date).toZonedDateTime(airport(flight.from)?.tz ?? 'UTC').epochMilliseconds;
  // Number webhooks stop six hours after departure. Allow status polling for
  // long flights, including those with no known arrival time.
  const end = flight.arrival
    ? Date.parse(flight.arrival) + 12 * hour
    : start + (flight.departure ? 36 : 60) * hour;
  return now >= start - 72 * hour && now <= end;
}

export function createAero(db: Database, connection: Connection, account: string) {
  const { request, usage, stop } = createRapid(db, connection, account);
  const pending = new Map<string, Promise<Match[]>>();

  function lookup(key: string, load: () => Promise<Match[]>) {
    const active = pending.get(key);
    if (active) return active;
    const result = load().finally(() => pending.delete(key));
    pending.set(key, result);
    return result;
  }

  function byNumber(number: string, date: string, saved?: Flight) {
    const priority = saved && isLive(saved, connection.now()) ? 'live' : undefined;
    const from = saved?.from;
    const to = saved?.to;
    const booked = saved?.operatingNumber ? flightNumber(saved.number) : undefined;
    return lookup(`${number}/${booked}/${date}/${from}/${to}/${priority}`, async () => {
      const path = `/flights/number/${number}/${date}?dateLocalRole=Departure&withLocation=true`;
      const input = await request(path, { units: statusUnits.AeroDataBox, priority });
      const now = connection.now();
      const primary = flights(input, { date, number, from, to }, now);
      // Prefer the operator. Accept a marketing row only when the traveler
      // explicitly linked those numbers, without a second billable lookup.
      if (!primary.length && booked && booked !== number) {
        return distinct(flights(input, { date, number: booked, from, to }, now));
      }
      return distinct(primary);
    });
  }

  async function search(q: Search): Promise<Match[]> {
    const parsed = query.safeParse(q);
    if (!parsed.success)
      throw new Error('Enter a departure date and either a flight number or two airport codes.');
    const input = parsed.data;
    if ('number' in input) return byNumber(numberFor(input.number), input.date);
    const { date, from, to } = input;
    if (from === to) throw new Error('Choose different origin and destination airports.');
    return lookup(`${date}/${from}/${to}`, async () => {
      const ranges = bounds(date, from);
      const path = `/flights/airports/${from.length === 3 ? 'iata' : 'icao'}/${from}`;
      const flags = 'direction=Departure&withLeg=true&withCancelled=true&withCodeshared=true&withLocation=true';
      const results: Match[] = [];
      for (let i = 1; i < ranges.length; i++) {
        const board = await request(`${path}/${ranges[i - 1]}/${ranges[i]}?${flags}`, {
          units: 2,
          pages: ranges.length - i,
        });
        results.push(...flights(board, input, connection.now()));
      }
      return distinct(results);
    });
  }

  async function refresh(flight: Flight): Promise<Report | undefined> {
    const number = numberFor(flight.operatingNumber?.trim() || flight.number);
    if (!day.safeParse(flight.date).success) throw new Error('Invalid departure date.');
    return reportFor(await byNumber(number, flight.date, flight), flight);
  }

  async function subscribe(number: string, url: string): Promise<string> {
    const callback = URL.parse(url);
    const port = Number(callback?.port);
    if (
      !callback ||
      callback.protocol !== 'https:' ||
      callback.username ||
      callback.password ||
      callback.hash ||
      (port && port < 49152 && ![80, 443, 8008, 8080].includes(port))
    ) {
      throw new Error('AeroDataBox alerts require a public HTTPS callback on a supported port.');
    }
    const path = `/subscriptions/webhook/FlightByNumber/${numberFor(number)}`;
    const result = subscription.safeParse(
      await request(path, { units: 0 }, 'POST', { url, maxDeliveryRetries: 0 }),
    );
    if (!result.success) throw new Error('AeroDataBox did not return a subscription ID.');
    return result.data.id;
  }

  async function unsubscribe(id: string): Promise<void> {
    if (!z.guid().safeParse(id).success) throw new Error('Invalid AeroDataBox subscription ID.');
    await request(`/subscriptions/webhook/${id}`, { units: 0 }, 'DELETE');
  }

  async function credits(): Promise<number> {
    const result = balance.safeParse(await request('/subscriptions/balance', { units: 0 }));
    if (!result.success) throw new Error('AeroDataBox did not return the alert credit balance.');
    return result.data.creditsRemaining;
  }

  async function refill(units: number): Promise<void> {
    const result = await request('/subscriptions/balance/refill', { units, priority: 'refill' }, 'POST', {
      credits: units,
    });
    if (result !== undefined && !balance.safeParse(result).success)
      throw new Error('AeroDataBox did not confirm the alert credit balance.');
  }

  return {
    search,
    refresh,
    subscribe,
    unsubscribe,
    credits,
    refill,
    webhook: (input: unknown) => webhook(input, connection.now()),
    usage,
    stop,
  };
}

export type Aero = ReturnType<typeof createAero>;
