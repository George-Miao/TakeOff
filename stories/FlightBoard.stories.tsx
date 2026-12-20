import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { FlightBoard } from '@/travel/Board';
import { flight, instant, now, report } from './fixtures';
import { airborne, airportBoard, booked, codeshare, completed, conditions, conflicting, diversion, diverted, inFlight, overnightDelay, routeOnly, shared, taipei } from './flightCases';
import { BoardCard } from './FlightFrames';
import { scenarios } from './scenarios';

const meta = {
  title: 'Components/Flights/Flight board',
  component: FlightBoard,
  render: BoardCard,
  parameters: { panel: 'full' },
  args: { flight: booked, now, open: fn(), updatesLimited: false },
} satisfies Meta<typeof FlightBoard>;
export default meta;
type Story = StoryObj<typeof meta>;

const justDue = flight({ departure: instant(-10), arrival: instant(410) });

const arriving = flight({ departure: instant(-425), arrival: instant(-5) });

const gateChange = report({ at: instant(-93), arrivalGate: 'C12', arrivalTerminal: 'T3', registration: 'G-DEMO' });

const examples = {
  Booking: { args: { flight: booked } },
  Scheduled: { args: { flight: booked, reports: [report({ status: 'scheduled' })] } },
  LimitedUpdates: { args: { updatesLimited: true, reports: [report({ status: 'scheduled' })] } },
  DaysAhead: {
    args: { flight: flight({ date: '2026-06-18', departure: instant(4_440), arrival: instant(4_860) }) },
  },
  CodeshareTerminals: { args: { flight: codeshare } },
  Boarding: { args: { flight: taipei, reports: [airportBoard] } },
  PastScheduledDeparture: { args: { flight: justDue } },
  Departed: {
    args: { flight: justDue, reports: [report({ status: 'departed', arrival: instant(410) })] },
  },
  Airborne: { args: { flight: inFlight, reports: [airborne] } },
  Landed: {
    args: {
      flight: arriving,
      reports: [report({ status: 'landed', landing: instant(-4), arrival: instant(7), arrivalGate: 'B6' })],
    },
  },
  AtTheGate: {
    name: 'At the gate with baggage belt',
    args: {
      flight: { ...arriving, outcome: 'flown' },
      reports: [report({
        status: 'arrived', actualDeparture: instant(-425), actualArrival: instant(-9),
        gate: '6', terminal: '1', arrivalGate: '265', arrivalTerminal: '2', belt: '15',
      })],
    },
  },
  RouteWithoutTimes: {
    args: { flight: flight({ departure: undefined, arrival: undefined, registration: 'G-XMPL' }) },
  },
  UnlistedAirports: {
    args: {
      flight: flight({ number: 'ZZZ73', airline: 'Air Charter', from: 'QXQ', to: 'ZZZ', departure: instant(-15), arrival: undefined }),
    },
  },
  PublicTimetable: { args: { flight: shared, open: undefined } },
  PublicRouteOnly: { args: { flight: routeOnly, open: undefined } },
  DelayWithoutEstimate: { args: { reports: [report({ status: 'delayed' })] } },
  DelayPastMidnight: {
    args: { reports: [overnightDelay] },
    globals: { viewport: { value: 'narrow', isRotated: false } },
  },
  DepartureStillUnchanged: {
    args: { reports: [report({ status: 'delayed', departure: booked.departure, arrival: instant(590) })] },
  },
  CancellationReported: { args: { reports: [report({ status: 'canceled' })] } },
  ConflictingCancellation: { args: { flight: taipei, reports: conflicting } },
  DiversionPending: {
    args: { flight: inFlight, reports: [report({ status: 'diverted', actualDeparture: instant(-166) })] },
  },
  RevisedDestination: { args: { flight: diverted, reports: [diversion] } },
  RecordedDiversion: { args: { flight: { ...completed, divertedTo: 'DUB' } } },
  ArrivalGateChanged: { args: { reports: [gateChange] } },
  ExpiredBackToBooking: { args: { reports: [{ ...gateChange, validUntil: instant(0) }] } },
  LocalGateOverNewerProvider: {
    args: {
      flight: taipei,
      reports: [
        report({ status: 'boarding', at: instant(0), fetched: instant(0), gate: 'D4', arrivalTerminal: '2', arrivalGate: 'A15' }),
        airportBoard,
      ],
    },
  },
  ConfirmedArrivalOverDeparture: {
    args: {
      flight: flight({
        number: 'BR129', airline: 'EVA Air', from: 'KIX', to: 'TPE',
        departure: instant(-195), arrival: instant(-20), outcome: 'flown',
      }),
      reports: [
        report({
          source: 'AeroDataBox', at: instant(-1), fetched: instant(0), status: 'departed',
          actualDeparture: instant(-187), gate: '32', terminal: '1', arrivalTerminal: '1', arrivalGate: 'A7',
        }),
        report({ source: 'TPE', status: 'arrived', actualArrival: instant(-12), arrivalTerminal: '2', arrivalGate: 'C5', belt: '7B' }),
      ],
    },
  },
  RegionalUpdates: {
    args: {
      flight: flight({ number: 'JL85', airline: 'Japan Airlines', from: 'HND', to: 'PVG', departure: instant(90), arrival: instant(260) }),
      reports: [
        report({ source: 'ODPT', status: 'scheduled', gate: '113', terminal: '3', departure: instant(90) }),
        report({ source: 'VariFlight', status: 'scheduled', arrivalTerminal: '1', arrival: instant(255) }),
      ],
    },
  },
  AirportConditions: {
    args: { reports: [report({ gate: '21', terminal: '8' }), conditions] },
  },
  ConditionsWithoutFlightStatus: { args: { reports: [conditions] } },
  MissingFlightNumber: {
    args: { flight: flight({ number: '', airline: undefined, arrival: undefined }) },
  },
} satisfies Record<string, Story>;

export const Playground = { name: 'Flight board', ...scenarios(examples, meta.args) };
