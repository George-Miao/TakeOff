import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { FlightBoard } from '@/travel/Board';
import { flight, instant, now, report } from './fixtures';
import { airportBoard, booked, conditions, taipei } from './flightCases';
import { BoardCard } from './FlightFrames';

const meta = {
  title: 'Flights/Board/Sources',
  component: FlightBoard,
  render: BoardCard,
  parameters: { layout: 'padded' },
  args: { flight: booked, now, open: fn() },
  argTypes: { detail: { control: false }, now: { control: false } },
} satisfies Meta<typeof FlightBoard>;
export default meta;
type Story = StoryObj<typeof meta>;

const gateChange = report({ at: instant(-93), arrivalGate: 'C12', arrivalTerminal: 'T3', registration: 'G-DEMO' });

export const ArrivalGateChanged: Story = { args: { reports: [gateChange] } };

export const ExpiredBackToBooking: Story = { args: { reports: [{ ...gateChange, validUntil: instant(0) }] } };

export const LocalGateOverNewerProvider: Story = {
  args: {
    flight: taipei,
    reports: [
      report({ status: 'boarding', at: instant(0), fetched: instant(0), gate: 'D4', arrivalTerminal: '2', arrivalGate: 'A15' }),
      airportBoard,
    ],
  },
};

export const ConfirmedArrivalOverDeparture: Story = {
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
};

export const RegionalUpdates: Story = {
  args: {
    flight: flight({ number: 'JL85', airline: 'Japan Airlines', from: 'HND', to: 'PVG', departure: instant(90), arrival: instant(260) }),
    reports: [
      report({ source: 'ODPT', status: 'scheduled', gate: '113', terminal: '3', departure: instant(90) }),
      report({ source: 'VariFlight', status: 'scheduled', arrivalTerminal: '1', arrival: instant(255) }),
    ],
  },
};

export const AirportConditions: Story = {
  args: { reports: [report({ gate: '21', terminal: '8' }), conditions] },
};

export const ConditionsWithoutFlightStatus: Story = { args: { reports: [conditions] } };

export const MissingFlightNumber: Story = {
  args: { flight: flight({ number: '', airline: undefined, arrival: undefined }) },
};
