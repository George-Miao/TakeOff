import type { PublicLeg } from '@shared/http';
import { publishable } from '@shared/live';
import type { Report, TrackInfo } from '@shared/model';
import { flight, instant, now, report } from './fixtures';

export const booked = flight({
  airline: 'British Airways',
  departureGate: '18',
  departureTerminal: 'T8',
  arrivalGate: 'B42',
  arrivalTerminal: 'Terminal 5',
  scheduledTakeoff: instant(140),
  scheduledLanding: instant(525),
  seat: '14A',
  cabin: 'Premium economy',
  aircraft: 'Boeing 777-300ER',
  registration: 'G-XMPL',
  notes: 'Window seat over the wing.\nCollect the transfer pass at arrivals.',
});

export const codeshare = flight({
  number: 'DL7840',
  airline: 'Korean Air',
  operatingNumber: 'KAL084',
  to: 'ICN',
  arrival: instant(1_010),
  seat: '24F',
});

export const inFlight = flight({
  ...booked,
  departure: instant(-180),
  arrival: instant(240),
  scheduledTakeoff: instant(-160),
  scheduledLanding: instant(225),
});

export const airborne = report({
  status: 'airborne',
  actualDeparture: instant(-166),
  takeoff: instant(-148),
  arrival: instant(217),
  aircraft: 'Airbus A350-1000',
  registration: 'G-DEMO',
  position: [50.2, -44.8, now - 3 * 60_000],
});

export const recording: TrackInfo = {
  state: 'recording',
  track: {
    source: 'adsb.lol',
    partial: true,
    paths: [[
      [40.64, -73.78, now - 148 * 60_000],
      [42.8, -68.4, now - 116 * 60_000],
      [46.6, -58.1, now - 68 * 60_000],
      [50.4, -44.2, now - 20_000],
    ]],
  },
};

export const completed = flight({
  ...booked,
  date: '2026-06-14',
  outcome: 'flown',
  departure: instant(-820),
  arrival: instant(-400),
  scheduledTakeoff: instant(-800),
  scheduledLanding: instant(-415),
  actualDeparture: instant(-820),
  takeoff: instant(-800),
  landing: instant(-431),
  actualArrival: instant(-416),
});

export const diverted = flight({ ...inFlight, divertedTo: 'DUB' });
export const diversion = report({ status: 'diverted', actualDeparture: instant(-166), arrival: instant(190) });

export const taipei = flight({
  number: 'BR130',
  airline: 'EVA Air',
  from: 'TPE',
  to: 'KIX',
  departure: instant(30),
  arrival: instant(170),
  departureGate: 'D4',
  arrivalGate: 'A14',
});

export const airportBoard = report({
  source: 'TPE',
  status: 'boarding',
  gate: 'F16',
  at: instant(-2),
  fetched: instant(-1),
  context: 'Boarding closes 15 minutes before departure.',
});

export const conflicting = [airportBoard, report({ status: 'canceled', gate: 'D4' })];

export const conditions = report({
  source: 'FAA',
  status: undefined,
  at: instant(-1),
  fetched: instant(0),
  context: 'JFK departures delayed 30 to 45 minutes due to thunderstorms.',
});

export const shared: PublicLeg = {
  from: 'JFK',
  to: 'LHR',
  date: booked.date,
  airline: 'BA',
  outcome: 'planned',
  departure: booked.departure,
  arrival: booked.arrival,
  report: publishable([report({ source: 'AeroDataBox', status: 'delayed', departure: instant(160), arrival: instant(565) })], now),
};

export const routeOnly: PublicLeg = { from: 'LHR', to: 'CDG', date: '2026-06-16', outcome: 'planned' };

export const overnightDelay: Report = report({ status: 'delayed', departure: instant(285), arrival: instant(703) });
