import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { FlightBoard } from '@/travel/Board';
import { flight, instant, now, report } from './fixtures';
import { airborne, airportBoard, booked, codeshare, inFlight, taipei, routeOnly, shared } from './flightCases';
import { BoardCard } from './FlightFrames';

const meta = {
  title: 'Flights/Board/Timetable',
  component: FlightBoard,
  render: BoardCard,
  parameters: { layout: 'padded' },
  args: { now, open: fn() },
  argTypes: { detail: { control: false }, now: { control: false } },
} satisfies Meta<typeof FlightBoard>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Booking: Story = { args: { flight: booked } };

export const DaysAhead: Story = {
  args: { flight: flight({ date: '2026-06-18', departure: instant(4_440), arrival: instant(4_860) }) },
};

export const CodeshareTerminals: Story = { args: { flight: codeshare } };

export const Boarding: Story = { args: { flight: taipei, reports: [airportBoard] } };

const justDue = flight({ departure: instant(-10), arrival: instant(410) });

export const PastScheduledDeparture: Story = { args: { flight: justDue } };

export const Departed: Story = {
  args: { flight: justDue, reports: [report({ status: 'departed', arrival: instant(410) })] },
};

export const Airborne: Story = { args: { flight: inFlight, reports: [airborne] } };

const arriving = flight({ departure: instant(-425), arrival: instant(-5) });

export const Landed: Story = {
  args: {
    flight: arriving,
    reports: [report({ status: 'landed', landing: instant(-4), arrival: instant(7), arrivalGate: 'B6' })],
  },
};

export const AtTheGate: Story = {
  args: {
    flight: { ...arriving, outcome: 'flown' },
    reports: [report({
      status: 'arrived', actualDeparture: instant(-425), actualArrival: instant(-9),
      arrivalGate: 'B6', arrivalTerminal: '5', belt: '12',
    })],
  },
};

export const RouteWithoutTimes: Story = {
  args: { flight: flight({ departure: undefined, arrival: undefined, registration: 'G-XMPL' }) },
};

export const UnlistedAirports: Story = {
  args: {
    flight: flight({ number: 'ZZZ73', airline: 'Air Charter', from: 'QXQ', to: 'ZZZ', departure: instant(-15), arrival: undefined }),
  },
};

export const PublicTimetable: Story = { args: { flight: shared, open: undefined } };

export const PublicRouteOnly: Story = { args: { flight: routeOnly, open: undefined } };
