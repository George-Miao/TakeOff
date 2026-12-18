import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { FlightBoard } from '@/travel/Board';
import { instant, now, report } from './fixtures';
import { booked, completed, conflicting, diverted, diversion, inFlight, taipei, overnightDelay } from './flightCases';
import { BoardCard } from './FlightFrames';

const meta = {
  title: 'Flights/Board/Disruptions',
  component: FlightBoard,
  render: BoardCard,
  parameters: { layout: 'padded' },
  args: { flight: booked, now, open: fn() },
  argTypes: { detail: { control: false }, now: { control: false } },
} satisfies Meta<typeof FlightBoard>;
export default meta;
type Story = StoryObj<typeof meta>;

export const DelayWithoutEstimate: Story = { args: { reports: [report({ status: 'delayed' })] } };

export const DelayPastMidnight: Story = {
  args: { reports: [overnightDelay] },
  globals: { viewport: { value: 'narrow', isRotated: false } },
};

export const DepartureStillUnchanged: Story = {
  args: { reports: [report({ status: 'delayed', departure: booked.departure, arrival: instant(590) })] },
};

export const CancellationReported: Story = { args: { reports: [report({ status: 'canceled' })] } };

export const ConflictingCancellation: Story = { args: { flight: taipei, reports: conflicting } };

export const DiversionPending: Story = {
  args: { flight: inFlight, reports: [report({ status: 'diverted', actualDeparture: instant(-166) })] },
};

export const RevisedDestination: Story = { args: { flight: diverted, reports: [diversion] } };

export const RecordedDiversion: Story = { args: { flight: { ...completed, divertedTo: 'DUB' } } };
