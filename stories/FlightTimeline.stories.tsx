import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, within } from 'storybook/test';
import { Timeline } from '@/travel/Board';
import { connection, flight, id, instant, now, report } from './fixtures';
import { diverted, diversion, overnightDelay, routeOnly, shared } from './flightCases';
import { scenarios } from './scenarios';

const [incoming, outbound] = connection;
const barcelona = flight({
  id: id(3), number: 'AF1448', from: 'CDG', to: 'BCN', date: '2026-06-16',
  departure: instant(1_035), arrival: instant(1_140),
});
const madrid = flight({
  id: id(4), number: 'IB412', from: 'BCN', to: 'MAD', date: '2026-06-16',
  departure: instant(1_320), arrival: instant(1_405),
});

const meta = {
  title: 'Components/Flights/Flight timeline',
  component: Timeline,
  parameters: { panel: 'inset' },
  args: { trips: [connection], now, inspect: fn() },
} satisfies Meta<typeof Timeline>;
export default meta;
type Story = StoryObj<typeof meta>;

const examples = {
  MixedFlights: {
    args: {
      trips: [connection, [barcelona], [madrid]],
      reports: {
        [incoming.id]: [report({ status: 'delayed', departure: instant(160), arrival: instant(565), gate: '14' })],
        [outbound.id]: [report({ departure: instant(630), arrival: instant(690), gate: 'B42' })],
        [barcelona.id]: [report({ status: 'canceled' })],
      },
    },
  },
  Connection: {},
  ScheduledConnection: {
    args: { reports: { [incoming.id]: [report({ gate: '14' })] } },
  },
  OvernightDelay: {
    args: { trips: [[incoming]], reports: { [incoming.id]: [overnightDelay] } },
  },
  SameDayTrips: {
    args: { trips: [connection, [flight({ id: id(3), number: 'AF1448', from: 'CDG', to: 'BCN' })]] },
  },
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
      trips: [[incoming, {
        ...outbound, from: 'LGW', date: '2026-06-16', departure: instant(1_025), arrival: instant(1_100),
      }]],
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
  MissingArrival: { args: { trips: [[{ ...incoming, arrival: undefined }, outbound]] } },
  DiversionAndAirportChange: {
    args: { trips: [[diverted, outbound]], reports: { [diverted.id]: [diversion] } },
  },
  InterruptedTrip: {
    args: {
      trips: [[
        incoming,
        { ...outbound, outcome: 'skipped' },
        barcelona,
      ]],
      reports: { [incoming.id]: [report({ status: 'canceled' })] },
    },
    globals: { viewport: { value: 'narrow', isRotated: false } },
  },
  PublicTrip: {
    args: { trips: [[shared, routeOnly]], inspect: undefined },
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

export const Playground = { name: 'Flight timeline', ...scenarios(examples, meta.args) };
