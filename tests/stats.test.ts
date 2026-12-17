import { expect, test } from 'bun:test';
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
