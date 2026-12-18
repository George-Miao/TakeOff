import { fn } from 'storybook/test';
import type { Flight, FlightActions, Report, Track, TrackInfo } from '@shared/model';
import type { Choice } from '../server/tracks/paths';

export const now = Date.parse('2026-06-15T12:00:00Z');
export const instant = (minutes: number) => new Date(now + minutes * 60_000).toISOString();
export const id = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

export function flight(overrides: Partial<Flight> = {}): Flight {
  return {
    id: id(1), number: 'BA178', from: 'JFK', to: 'LHR', date: '2026-06-15',
    departure: instant(120), arrival: instant(540), outcome: 'planned', source: 'manual',
    ...overrides,
  };
}

export function report(overrides: Partial<Report> = {}): Report {
  return {
    source: 'FlightAware', status: 'scheduled', at: instant(-3), fetched: instant(-2), validUntil: instant(60),
    ...overrides,
  };
}

export const connection = [
  flight({
    tripId: id(900), airline: 'British Airways', aircraft: 'Boeing 777-300ER', seat: '17A', cabin: 'Premium economy',
    departureTerminal: '8', arrivalTerminal: '5', notes: 'Window seat. One checked bag through to Paris.',
  }),
  flight({
    id: id(2), tripId: id(900), number: 'BA326', from: 'LHR', to: 'CDG', airline: 'British Airways',
    departure: instant(635), arrival: instant(705), seat: '8C', departureTerminal: '5', arrivalTerminal: '2B',
  }),
];

export const onward = [
  flight({
    id: id(3), date: '2026-07-12', number: 'AF274', from: 'CDG', to: 'HND', airline: 'Air France',
    departure: '2026-07-12T19:55:00Z', arrival: '2026-07-13T09:10:00Z',
  }),
  flight({
    id: id(4), date: '2026-07-20', number: 'JL913', from: 'HND', to: 'OKA', airline: 'Japan Airlines',
    departure: '2026-07-20T01:30:00Z', arrival: '2026-07-20T04:30:00Z',
  }),
  flight({
    id: id(5), date: '2027-02-11', number: 'NH110', from: 'HND', to: 'JFK', airline: 'ANA',
    departure: '2027-02-11T01:20:00Z', arrival: '2027-02-11T14:10:00Z',
  }),
];

// Service dates are local to the origin. Departures at 10 UTC keep each of these origins on that date.
const sectors: [string, string, string, string, string, number][] = [
  ['JFK', 'LHR', 'BA178', 'British Airways', '777-300ER', 420],
  ['LHR', 'AMS', 'KL1002', 'KLM', 'E190', 80],
  ['AMS', 'OSL', 'KL1199', 'KLM', '737-800', 110],
  ['OSL', 'LHR', 'SK805', 'SAS', 'A320neo', 145],
  ['LHR', 'JFK', 'BA117', 'British Airways', '777-300ER', 480],
  ['JFK', 'SFO', 'B615', 'JetBlue', 'A321', 384],
  ['SFO', 'HND', 'NH107', 'ANA', '787-9', 670],
  ['HND', 'CTS', 'JL517', 'Japan Airlines', 'A350-900', 95],
  ['CTS', 'HND', 'NH70', 'ANA', '777-200', 99],
  ['HND', 'ICN', 'KE720', 'Korean Air', 'A330-300', 148],
  ['ICN', 'TPE', 'BR159', 'EVA Air', 'A330-300', 170],
  ['TPE', 'SIN', 'SQ877', 'Singapore Airlines', '787-10', 285],
  ['SIN', 'SYD', 'QF2', 'Qantas', 'A380-800', 475],
  ['SYD', 'LAX', 'QF11', 'Qantas', 'A380-800', 830],
  ['LAX', 'JFK', 'DL415', 'Delta Air Lines', '767-300', 335],
];

export const history = Array.from({ length: 38 }, (_, index): Flight => {
  const [from, to, number, airline, aircraft, duration] = sectors[index % sectors.length];
  const start = Date.UTC(2023, index, 12, 10);
  const time = (minutes: number) => new Date(start + minutes * 60_000).toISOString();
  const delay = [0, -12, 23, 8, 71, -4][index % 6];
  return {
    id: id(100 + index), number, from, to, airline, aircraft, outcome: 'flown',
    source: index % 2 ? 'flighty' : 'byair', date: time(0).slice(0, 10),
    departure: time(0), arrival: time(duration),
    ...(index % 4 !== 1 && {
      actualDeparture: time(Math.max(-4, delay - 5)), actualArrival: time(duration + delay),
      takeoff: time(Math.max(0, delay) + 9), landing: time(duration + delay - 7),
    }),
  };
});

export const review = [
  flight({ id: id(6), number: 'AA101', date: '2026-06-10', departure: instant(-7070), arrival: instant(-6620), outcome: 'review' }),
  flight({ id: id(7), number: 'DL3', date: '2026-06-11', departure: instant(-5610), arrival: instant(-5200), outcome: 'canceled' }),
  flight({ id: id(8), number: '', date: '2026-06-12', departure: undefined, arrival: undefined, outcome: 'skipped' }),
];

const path: Track['paths'][number] = [
  [40.64, -73.78], [41.25, -71.7], [43.2, -65.9], [46.8, -57], [50.2, -47], [52.8, -37],
  [54, -28], [54.2, -20], [53.1, -10], [52.4, -5], [51.5, -1.1], [51.47, -0.46],
];
const full: Track = { paths: [path], source: 'GPX', partial: false, distanceKm: 5621 };
const partial: Track = {
  paths: [path.slice(0, 6).map(([lat, lon], i) => [lat, lon, now - (210 - i * 41) * 60_000])],
  source: 'adsb.lol', partial: true,
};
const choices: Choice[] = [
  { ...partial, key: 'partial', registration: 'G-STBK', callSign: 'BAW178', reason: 'Call sign matches. Coverage ends over the Atlantic.' },
  { ...full, key: 'complete', source: 'adsb.lol', registration: 'G-STBJ', hex: '406a9e', reason: 'Route and times match, registration differs.' },
];
export const tracks: Record<TrackInfo['state'], TrackInfo> = {
  queued: { state: 'queued' },
  recording: { state: 'recording', track: partial },
  ready: { state: 'ready', track: full },
  missing: { state: 'missing' },
  review: { state: 'review', candidates: choices },
  failed: { state: 'failed', message: 'The archive closed the connection before the track finished downloading.' },
};

export function actions(overrides: Partial<FlightActions> = {}): FlightActions {
  return {
    flights: connection, reports: {}, tracks: {}, online: true,
    save: fn<FlightActions['save']>(async () => { }),
    edit: fn<FlightActions['edit']>(), inspect: fn<FlightActions['inspect']>(),
    sync: fn<FlightActions['sync']>(async () => { }),
    ...overrides,
  };
}
