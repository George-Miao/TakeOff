import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, within } from 'storybook/test';
import { Timeline } from '@/travel/Board';
import { connection, flight, id, instant, now, report } from './fixtures';
import { diverted, diversion, overnightDelay, routeOnly, shared } from './flightCases';
import { scenarios } from './scenarios';

const [incoming, outbound] = connection;

const meta = {
  title: 'Components/Flights/Flight timeline',
  component: Timeline,
  parameters: { layout: 'padded' },
  args: { legs: connection, now, inspect: fn() },
  decorators: [
    (Story) => (
      <div className="panel" style={{ maxWidth: 1024, marginInline: 'auto' }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Timeline>;
export default meta;
type Story = StoryObj<typeof meta>;

const examples = {
  Connection: {},
  CurrentFlight: {
    args: {
      current: incoming.id,
      reports: {
        [incoming.id]: [report({ departure: incoming.departure, arrival: instant(530), gate: '18' })],
        [outbound.id]: [report({ source: 'AeroDataBox', gate: 'B42' })],
      },
    },
    globals: { viewport: { value: 'phone', isRotated: false } },
  },
  AirportTransfer: {
    args: {
      legs: [incoming, {
        ...outbound, from: 'LGW', date: '2026-06-16', departure: instant(1_025), arrival: instant(1_100),
      }],
    },
  },
  RevisedTimesOverlap: {
    args: {
      reports: {
        [incoming.id]: [overnightDelay],
        [outbound.id]: [report({ status: 'delayed', departure: instant(655), arrival: instant(725) })],
      },
    },
  },
  MissingArrival: { args: { legs: [{ ...incoming, arrival: undefined }, outbound] } },
  DiversionAndAirportChange: {
    args: { legs: [diverted, outbound], reports: { [diverted.id]: [diversion] } },
  },
  InterruptedTrip: {
    args: {
      legs: [
        incoming,
        { ...outbound, outcome: 'skipped' },
        flight({ id: id(3), number: 'AF1448', from: 'CDG', to: 'BCN', date: '2026-06-16', departure: instant(1_035), arrival: instant(1_140) }),
      ],
      reports: { [incoming.id]: [report({ status: 'canceled' })] },
    },
    globals: { viewport: { value: 'narrow', isRotated: false } },
  },
  PublicTrip: {
    args: { legs: [shared, routeOnly], inspect: undefined },
    async play({ canvasElement }) {
      const leg = within(canvasElement).getByText(routeOnly.to).closest('.tf-leg-body')!;
      const body = leg.getBoundingClientRect();
      const cities = leg.querySelector('.tf-route-name')!.getBoundingClientRect();
      const times = leg.querySelector('.tf-leg-route')!.getBoundingClientRect();
      const above = Math.min(cities.top, times.top) - body.top;
      const below = body.bottom - Math.max(cities.bottom, times.bottom);
      await expect(above).toBeCloseTo(below, 0);
    },
  },
} satisfies Record<string, Story>;

export const Playground = { name: 'Flight timeline', ...scenarios(examples) };
