import { expect, test } from 'bun:test';
import { flightReport } from '@shared/report';
import { ownerRoutes } from '@/history/routes';
import type { Flight, Point } from '../shared/model';
import { statistics } from '../shared/stats';

const leg: Flight = {
  id: 'd03c200f-f324-4ef9-bb92-6004c1ee6432',
  source: 'manual',
  number: 'ZX502',
  from: 'LAX',
  to: 'SFO',
  date: '2024-12-31',
  outcome: 'flown',
};

test('local service year and flown outcome govern totals, even across UTC midnight', () => {
  const stats = statistics(
    [
      { ...leg, hidden: true, departure: '2025-01-01T07:00Z', arrival: '2025-01-01T08:00Z' },
      { ...leg, date: '2025-01-01' },
      { ...leg, outcome: 'canceled' },
      { ...leg, outcome: 'planned' },
      { ...leg, outcome: 'review' },
      { ...leg, outcome: 'skipped' },
    ],
    2024,
  );
  expect(stats.flights).toBe(1);
  expect(stats.duration.scheduled.minutes).toBe(60);
  expect(stats.distanceKm).toBeGreaterThan(540);
  expect(stats.distanceKm).toBeLessThan(550);
});

test('public aggregates do not carry free text, dates or the direction of a past itinerary', () => {
  const stats = statistics([
    {
      ...leg,
      from: 'SFO',
      to: 'LAX',
      sourceId: 'source-key',
      operatingNumber: 'ZX572',
      departure: '2025-01-01T06:00Z',
      seat: '1C',
      cabin: 'business',
      registration: 'N099',
      airline: 'Example Air',
      aircraft: 'Test Jet',
      notes: 'summer vacation',
    },
    { ...leg, airline: '  EXAMPLE   AIR ', aircraft: 'test jet' },
  ]);
  expect(stats.routes).toEqual([{ from: 'LAX', to: 'SFO', count: 2 }]);
  expect(stats.airports).toEqual([
    { code: 'LAX', count: 2 },
    { code: 'SFO', count: 2 },
  ]);
  expect(stats.airlines).toBe(1);
  expect(stats.aircraft).toBe(1);
  JSON.stringify(stats, (_, value) => {
    if (typeof value === 'string') expect(['LAX', 'SFO']).toContain(value);
    return value;
  });
});

test('flight time uses complete pairs only, prioritizing actuals and respecting offsets', () => {
  const stats = statistics([
    {
      ...leg,
      actualDeparture: '2024-11-03T01:30-07:00',
      actualArrival: '2024-11-03T01:40-08:00',
      departure: '2024-11-03T08:00Z',
      arrival: '2024-11-03T09:00Z',
    },
    {
      ...leg,
      actualDeparture: '2025-01-01T08:04Z',
      landing: '2025-01-01T09:15Z',
      departure: '2025-01-01T08:00Z',
      arrival: '2025-01-01T09:00Z',
    },
    { ...leg, takeoff: '2025-01-01T09:05Z', landing: '2025-01-01T09:50Z' },
    { ...leg, actualDeparture: '2025-01-01T12:00Z', actualArrival: '2025-01-01T11:00Z' },
    leg,
  ]);
  expect(stats.duration.actual).toEqual({ flights: 2, minutes: 115 });
  expect(stats.duration.scheduled).toEqual({ flights: 1, minutes: 60 });
  expect(stats.delays).toEqual({ measured: 1, count: 1, minutes: 40 });
});

test('arrival delays compare like events at the 15-minute boundary, excluding diversions', () => {
  const stats = statistics([
    { ...leg, arrival: '2024-12-31T19:30Z', actualArrival: '2024-12-31T19:44:59Z' },
    { ...leg, scheduledLanding: '2024-12-31T19:30Z', landing: '2024-12-31T19:45Z' },
    { ...leg, arrival: '2024-12-31T19:30Z', landing: '2024-12-31T20:00Z' },
    {
      ...leg,
      divertedTo: 'YVR',
      departure: '2024-12-31T18:15Z',
      arrival: '2024-12-31T19:30Z',
      actualArrival: '2024-12-31T20:45Z',
    },
  ]);
  expect(stats.delays).toEqual({ measured: 2, count: 1, minutes: 15 });
  expect(stats.duration.scheduled.flights).toBe(0);
  expect(stats.countries).toBe(2);
  expect(stats.routes).toEqual([
    { from: 'LAX', to: 'SFO', count: 3 },
    { from: 'LAX', to: 'YVR', count: 1 },
  ]);
});

test('unmapped codes preserve a flown entry without inventing distance or time', () => {
  const stats = statistics([
    { ...leg, to: '9ZZ9', aircraft: 'Unknown', airline: ' ' },
    { ...leg, to: 'LAX' },
  ]);
  expect(stats.flights).toBe(2);
  expect(stats.distanceFlights).toBe(1);
  expect(stats.distanceKm).toBe(0);
  expect(stats.countryAirports).toBe(1);
  expect(stats.airports[0]).toEqual({ code: 'LAX', count: 2 });
  expect(stats.aircraftFlights).toBe(0);
  expect(stats.duration.actual.flights + stats.duration.scheduled.flights).toBe(0);
});

test('year comparisons exclude the prior year from records, rankings and arrival samples', () => {
  const report = flightReport([
    { ...leg, date: '2023-12-31', airline: 'Previous', to: 'SYD' },
    { ...leg, date: '2022-12-31' },
    { ...leg, outcome: 'planned', to: 'JFK' },
    {
      ...leg, hidden: true, airline: 'Example Air', registration: 'N123',
      departure: '2025-01-01T07:00Z', actualDeparture: '2025-01-01T07:15Z',
      arrival: '2025-01-01T08:00Z', actualArrival: '2025-01-01T08:14:59Z',
    },
    { ...leg, date: '2024-11-15', airline: ' EXAMPLE   air ', registration: 'n123', to: '9ZZ9' },
  ], '2024');
  const [current, previous] = report.activity;
  expect(report.activity).toHaveLength(2);
  expect(current).toMatchObject({ year: '2024', flights: 2, located: 1, measured: 1, timed: 1, delays: 0 });
  expect(previous).toMatchObject({ year: '2023', flights: 1, located: 1, measured: 0 });
  expect(current.months[11]).toMatchObject({ flights: 1, measured: 1, delays: 0, timed: 1 });
  expect(current.months[10]).toMatchObject({ flights: 1, measured: 0, located: 0, timed: 0 });
  expect(report.arrivals.recovered).toBe(1);
  expect(report.rankings.airline).toMatchObject([{ name: 'Example Air', measured: 1, delays: 0 }]);
  expect(report.rankings.registration).toMatchObject([{ flights: 2, located: 1, timed: 1 }]);
  expect(report.records.map((r) => [r.title, r.flights[0].to])).toEqual([['Longest flight', 'SFO']]);
});

test('records use the actual destination, measured runway time and only comparable delays', () => {
  const diverted = {
    ...leg, id: 'diverted', divertedTo: 'YVR', departure: '2024-12-31T08:00Z', arrival: '2024-12-31T09:00Z',
    takeoff: '2024-12-31T08:15Z', landing: '2024-12-31T11:00Z', actualArrival: '2024-12-31T11:10Z',
  };
  const late = {
    ...leg, id: 'late', scheduledLanding: '2024-12-31T19:00Z', landing: '2024-12-31T20:00Z',
    departure: '2024-12-31T15:00Z', arrival: '2024-12-31T19:30Z',
  };
  const report = flightReport([
    late, diverted,
    { ...leg, outcome: 'canceled' },
    { ...leg, date: '2024-01-01', arrival: '2024-01-01T11:00Z', actualArrival: '2024-01-01T10:52Z' },
    { ...leg, date: '2024-02-01', arrival: '2024-02-01T11:00Z', actualArrival: '2024-02-01T11:15Z' },
  ], 'all');
  expect(report.activity[0].months[11]).toMatchObject({ flights: 2, measured: 1, delays: 1, minutes: 435 });
  expect(report.arrivals).toMatchObject({ early: 1, overHour: 1 });
  expect(report.rankings.airline).toEqual([]);
  const records = Object.fromEntries(report.records.map((entry) => [entry.title, entry]));
  expect(records['Longest flight'].flights).toEqual([diverted]);
  expect(records['Longest time aloft'].value).toBe(165);
  expect(records['Longest delay']).toMatchObject({ value: 60, flights: [late] });
  expect(records['Busiest day'].flights).toEqual([diverted, late]);
});

test('the arrival chart keeps early seconds, exact delay boundaries and both open ends in distinct bins', () => {
  const arrival = '2024-12-31T12:00Z';
  const flights = [-3600, -1800, -1, 0, 299, 300, 899, 900, 3599, 3600, 7200].map(seconds => ({
    ...leg, arrival, actualArrival: new Date(Date.parse(arrival) + seconds * 1000).toISOString(),
  }));
  const { arrivals } = flightReport([...flights, { ...flights[0], divertedTo: 'YVR' }], '2024');
  expect(arrivals.histogram).toEqual([1, 1, 0, 0, 0, 0, 1, 2, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1, 2]);
  expect(arrivals.early).toBe(3);
  expect(arrivals.overHour).toBe(2);
});

test('owner map preserves track gaps, with direct connections for untracked legs only', () => {
  const paths: Point[][] = [
    [
      [34, -118],
      [35, -119],
    ],
    [
      [37, -121],
      [37.6, -122.3],
    ],
  ];
  const routes = ownerRoutes(
    [
      leg,
      { ...leg, id: 'return', from: 'SFO', to: 'LAX' },
      { ...leg, id: 'repeat' },
      { ...leg, id: 'diverted', divertedTo: 'YVR' },
      { ...leg, id: 'pending', outcome: 'review', to: 'SEA' },
    ],
    {
      [leg.id]: { state: 'ready', track: { source: 'GPX', paths, partial: true } },
      return: { state: 'recording', track: { source: 'adsb.lol', paths: [[[37.6, -122.3]]], partial: true } },
      diverted: { state: 'review', candidates: [{ source: 'KML', paths, partial: false }] },
    },
  );
  expect(routes).toEqual([
    { from: 'LAX', to: 'SFO', paths },
    { from: 'SFO', to: 'LAX' },
    { from: 'LAX', to: 'YVR' },
  ]);
});
