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

test('public reports compare service months and rank known carriers and models without exposing a flight', () => {
  const delayed = leg('SFO', 'LHR', '2024-12-31', {
    outcome: 'flown', number: 'BA286', sourceId: 'PRIVATE_ID', airline: 'PRIVATE_AIRLINE', aircraft: 'Boeing 777-300ER',
    departure: '2025-01-01T02:00Z', arrival: '2025-01-01T12:00Z', actualArrival: '2025-01-01T12:45Z',
    takeoff: '2025-01-01T02:30Z', landing: '2025-01-01T12:30Z',
  });
  const sameDay = leg('LHR', 'AMS', delayed.date, {
    outcome: 'flown', number: 'BA438', aircraft: 'A320 PRIVATE_NOTE', airline: 'BA', divertedTo: 'CDG',
  });
  const previous = leg('OSL', 'BGO', '2023-12-01', { outcome: 'flown', airline: 'PRIVATE', aircraft: 'PRIVATE' });
  const hidden = leg('HND', 'JFK', delayed.date, { hidden: true, outcome: 'flown', aircraft: 'A350-900', number: 'JL6' });
  const page = profile('Owner', { ...defaults, showStats: true }, [previous, delayed, sameDay, hidden, later], {}, now)!;
  const { all, 2024: year, 2023: rejected } = page.years!;
  expect(all.activity.map((row) => [row.year, row.months[11].flights])).toEqual([['2024', 2], ['2023', 1]]);
  expect(rejected).toMatchObject({
    airlines: 0, airlineFlights: 0, aircraft: 0, aircraftFlights: 0,
    report: { rankings: { airline: [], aircraft: [] } },
  });
  for (const period of [year, all]) {
    expect(period).toMatchObject({ airlines: 1, airlineFlights: 2, aircraft: 1, aircraftFlights: 1 });
  }
  expect(year.report.rankings.airline).toMatchObject([{ name: 'British Airways', flights: 2, measured: 1, delays: 1 }]);
  expect(year.report.rankings.aircraft).toMatchObject([{ name: '777-300ER', flights: 1 }]);
  expect(year.report.arrivals.histogram[16]).toBe(1);
  expect(year.report.records).toMatchObject([
    { title: 'Longest flight', route: { from: 'LHR', to: 'SFO' } },
    { title: 'Shortest flight', route: { from: 'CDG', to: 'LHR' } },
    { title: 'Longest time aloft', value: 600 },
    { title: 'Longest delay', value: 45 },
    { title: 'Busiest day', value: 2 },
  ]);
  expect(JSON.stringify(page)).not.toMatch(/PRIVATE|BA286|BA438|202\d-\d\d-|HND|JFK|A350|MAD|AMS|registration|sourceId|"id"|"flights":\[/);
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
