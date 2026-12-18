import { expect, test } from 'bun:test';
import { defaults, type Flight, type Report } from '../shared/model';
import { profile } from '../server/profile';

const now = Date.parse('2026-05-13T00:00Z');
function leg(from: string, to: string, day: string, data: Partial<Flight> = {}): Flight {
  return {
    id: crypto.randomUUID(),
    from,
    to,
    source: 'manual',
    date: day,
    departure: `${day}T05:00:00Z`,
    number: 'PRIVATE77',
    seat: 'PRIVATE_SEAT',
    departureTerminal: 'PRIVATE_DEPARTURE',
    arrivalTerminal: 'PRIVATE_ARRIVAL',
    cabin: 'PRIVATE_CABIN',
    notes: 'PRIVATE_NOTES',
    registration: 'PRIVATE_TAIL',
    outcome: 'planned',
    ...data,
  };
}
const first = leg('TPE', 'HND', '2026-06-01', { tripId: crypto.randomUUID() });
const connection = leg('HND', 'SFO', '2026-06-02', { tripId: first.tripId });
const later = leg('LHR', 'MAD', '2026-07-01');
const history = leg('OSL', 'BGO', '2020-01-01', { source: 'flighty', outcome: 'flown' });
const opts = { ...defaults, showTrips: true, showStats: true };

test('visibility flags are independent, private by default, and can be revoked', () => {
  const flights = [history, first];
  expect(profile('Owner', defaults, flights, {}, now)).toBeNull();
  const trips = profile('Owner', { ...opts, showStats: false }, flights, {}, now)!;
  expect(trips.years).toBeUndefined();
  expect(trips.trips?.[0][0].from).toBe('TPE');
  const stats = profile('Owner', { ...opts, showTrips: false }, flights, {}, now)!;
  expect(stats.trips).toBeUndefined();
  expect(stats.years?.['2020']).toBeDefined();
  expect(JSON.stringify(stats)).not.toMatch(/PRIVATE|2020-01-01|TPE/);
  expect(profile('Owner', defaults, flights, {}, now)).toBeNull();
});

test('show every upcoming trip in time order, keeping connecting flights together', () => {
  const flights = [
    { ...later, number: 'BA456', airline: 'PRIVATE_AIRLINE' },
    connection,
    { ...first, outcome: 'flown' as const },
    leg('CDG', 'LAX', '2026-05-28'),
    leg('JFK', 'LAX', '2026-07-02', { outcome: 'canceled' }),
    leg('PVG', 'HKG', '2026-07-03', { outcome: 'skipped' }),
  ];
  const page = profile('Owner', opts, flights, {}, Date.parse('2026-06-01T10:00Z'))!;
  expect(page.trips?.map((trip) => trip.map((leg) => leg.from))).toEqual([['TPE', 'HND'], ['LHR']]);
  expect(page.trips?.[1][0].airline).toBe('BA');
  expect(JSON.stringify(page)).not.toMatch(/PRIVATE|BA456|tripId|"id"/);
  const completed = profile(
    'Owner',
    opts,
    [
      { ...first, outcome: 'flown' },
      { ...connection, outcome: 'flown' },
    ],
    {},
    now,
  )!;
  expect(completed.trips).toEqual([]);
});

test('a hidden leg suppresses its entire trip, in both views, including completed flights', () => {
  const flights = [later, { ...first, outcome: 'flown' as const }, { ...connection, hidden: true }, history];
  const view = profile('Owner', opts, flights, {}, now)!;
  expect(view.trips).toMatchObject([[{ from: 'LHR', to: 'MAD' }]]);
  expect(JSON.stringify(view)).not.toMatch(/HND|TPE|SFO|PRIVATE/);
  expect(Object.keys(view.years!).sort()).toEqual(['2020', 'all']);
});

test('a restricted live report does not change independently entered itinerary or reach visitors', () => {
  const at = new Date(now).toISOString();
  const report: Report = {
    source: 'VariFlight',
    at,
    fetched: at,
    validUntil: new Date(now + 100000).toISOString(),
    departure: '2026-06-01T11:35:00Z',
    position: [22, 108],
    gate: 'PRIVATE_GATE',
    belt: 'PRIVATE_BELT',
    status: 'delayed',
  };
  const page = profile('Owner', opts, [first], { [first.id]: [report] }, now)!;
  expect(page.trips?.[0][0].departure).toEqual(first.departure);
  expect(JSON.stringify(page)).not.toMatch(/VariFlight|PRIVATE|11:35|delayed|position/);
});

test('a FlightAware connection follows trip visibility in the itinerary and statistics', () => {
  const arriving: Flight = { ...first, source: 'flightaware', outcome: 'flown' };
  const view = profile('Owner', opts, [arriving, connection, history], {}, now)!;
  expect(view.trips).toMatchObject([[{ from: 'TPE', to: 'HND' }, { from: 'HND', to: 'SFO' }]]);
  expect(view.years?.all.flights).toBe(2);
  expect(view.years?.['2026'].flights).toBe(1);
  expect(JSON.stringify(view)).not.toMatch(/PRIVATE|flightaware/i);

  const hidden = profile('Owner', opts, [{ ...arriving, hidden: true }, connection, history], {}, now)!;
  expect(hidden.trips).toEqual([]);
  expect(hidden.years?.all.flights).toBe(1);
  expect(JSON.stringify(hidden)).not.toMatch(/TPE|HND|SFO/);
});

test('visitor disruption data does not carry over after expiry', () => {
  const at = new Date(now).toISOString();
  const report: Report = {
    source: 'TPE',
    at,
    fetched: at,
    validUntil: new Date(now + 120000).toISOString(),
    status: 'delayed',
    gate: 'PRIVATE_GATE',
    terminal: 'PRIVATE_TERMINAL',
    context: 'PRIVATE_CONTEXT',
  };
  const reports = { [first.id]: [report] };
  const current = profile('Owner', opts, [first], reports, now)!;
  expect(current.trips?.[0][0].report?.status).toBe('delayed');
  expect(JSON.stringify(current)).not.toContain('PRIVATE');
  expect(profile('Owner', opts, [first], reports, now + 240000)?.trips?.[0][0].report).toBeUndefined();
});
