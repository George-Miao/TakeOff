import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { FlightDetail } from '@/travel/FlightDetail';
import { api } from '@/utils/api';
import { actions, connection, flight, id, instant, report, review, tracks } from './fixtures';
import { airborne, booked, codeshare, completed, conditions, conflicting, diversion, diverted, inFlight, recording, taipei } from './flightCases';
import { FlightDialog, showSection } from './FlightDialog';
import type { FlightActions } from '@shared/model';
import { overview, pending } from './store';
import { scenarios } from './scenarios';

const meta = {
  title: 'Components/Flights/Flight detail',
  component: FlightDetail,
  render: (props) => <FlightDialog {...props} />,
  parameters: { panel: 'full' },
  args: {
    ...actions({ flights: [booked] }), flight: booked, updatesLimited: false,
    usage: overview.usage, pending: false, onRefresh: (id: string) => api<void>('/api/refresh', { id }),
  },
} satisfies Meta<typeof FlightDetail>;
export default meta;
type Story = StoryObj<typeof meta>;

const privateTrip = [{ ...connection[0], hidden: true }, { ...connection[1], muted: true }];

const overdue = flight({ date: '2026-06-14', departure: instant(-820), arrival: instant(-400) });

const showReview = (canvas: HTMLElement) => showSection(canvas, 'Did you take this flight?');

function reviewCase({ args, play, ...rest }: Story): Story {
  return {
    ...rest,
    args: { flight: overdue, flights: [overdue], ...args },
    play: play ?? (async ({ canvasElement }) => { await showReview(canvasElement); }),
  };
}

const examples = {
  ScheduledRunways: {},
  Codeshare: {
    args: { flight: codeshare, reports: { [codeshare.id]: [report({ aircraft: 'Boeing 747-8', registration: 'HL0001' })] } },
    play: async ({ canvasElement }) => { await showSection(canvasElement, 'Korean Air'); },
  },
  InTheAir: {
    args: { flight: inFlight, reports: { [inFlight.id]: [airborne] }, tracks: { [inFlight.id]: recording } },
  },
  EquipmentChange: {
    args: {
      flight: booked,
      reports: { [booked.id]: [report({ aircraft: 'Airbus A350-1000', registration: 'G-DEMO', gate: '21' }), conditions] },
    },
    play: async ({ canvasElement }) => { await showSection(canvasElement, 'British Airways'); },
  },
  GateToGate: {
    args: { flight: completed, tracks: { [completed.id]: tracks.ready } },
  },
  RunwayEventsOnly: {
    args: {
      flight: flight({
        date: '2026-06-14', outcome: 'flown', number: '', departure: undefined, arrival: undefined,
        takeoff: completed.takeoff, landing: completed.landing,
      }),
      tracks: { [completed.id]: tracks.missing },
    },
  },
  OvernightDiversion: {
    args: {
      flight: {
        ...completed, divertedTo: 'CDG', departure: instant(-1_230), arrival: instant(-795),
        scheduledTakeoff: instant(-1_203), scheduledLanding: instant(-810), actualDeparture: instant(-1_215),
        takeoff: instant(-1_190), landing: instant(-770), actualArrival: instant(-758),
      },
    },
    globals: { viewport: { value: 'phone', isRotated: false } },
  },
  Offline: {
    args: {
      flight: inFlight, online: false, reports: { [inFlight.id]: [airborne, conditions] }, tracks: { [inFlight.id]: recording },
    },
  },
  HiddenAndMutedTrip: {
    args: { flight: privateTrip[0], flights: privateTrip },
    globals: { viewport: { value: 'narrow', isRotated: false } },
    play: async ({ canvasElement }) => { await showSection(canvasElement, /^Trip/); },
  },
  ShareTrip: {
    args: { flight: connection[1], flights: connection },
    async play({ canvasElement }) {
      const panel = await showSection(canvasElement, /^Trip/);
      await userEvent.click(panel.getByRole('button', { name: 'Share trip' }));
      const dialog = within(await within(canvasElement.ownerDocument.body).findByRole('dialog', { name: 'Share trip' }));
      await userEvent.click(await dialog.findByRole('button', { name: 'Create link' }));
      await dialog.findByRole('textbox', { name: 'Trip link' });
    },
  },
  PossibleConnections: {
    args: {
      flights: [
        flight({ id: id(3), number: 'B6011', from: 'BOS', to: 'JFK', departure: instant(-90), arrival: instant(-20) }),
        booked,
        { ...connection[1], tripId: undefined },
      ],
    },
    play: async ({ canvasElement }) => { await showSection(canvasElement, /^Trip/); },
  },
  CanceledWithoutTrack: {
    args: { flight: { ...booked, outcome: 'canceled' } },
    play: async ({ canvasElement }) => { await showSection(canvasElement, /^Trip/); },
  },
  NotInLogbook: { args: { flights: [] } },
  PastArrival: reviewCase({}),
  PastServiceDay: reviewCase({
    args: { flight: { ...overdue, number: '', departure: undefined, arrival: undefined } },
  }),
  MarkedForReview: reviewCase({ args: { flight: review[0], flights: [review[0]] } }),
  ConflictingReports: reviewCase({
    args: { flight: taipei, reports: { [taipei.id]: conflicting } },
    globals: { viewport: { value: 'phone', isRotated: false } },
  }),
  Diverted: reviewCase({
    args: { flight: diverted, reports: { [diverted.id]: [diversion] } },
  }),
  SavingDecision: reviewCase({
    args: { save: fn<FlightActions['save']>(pending) },
    play: async ({ canvasElement }) => {
      const dialog = await showReview(canvasElement);
      const mark = dialog.getByRole('button', { name: 'Mark as arrived' });
      await userEvent.click(mark);
      await expect(mark).toBeDisabled();
    },
  }),
  UnspecifiedSaveError: reviewCase({
    args: { save: fn<FlightActions['save']>(() => Promise.reject(null)) },
    play: async ({ canvasElement }) => {
      const dialog = await showReview(canvasElement);
      await userEvent.click(dialog.getByRole('button', { name: 'Canceled' }));
      await expect(await dialog.findByRole('alert')).toHaveTextContent('Unable to save your choice.');
    },
  }),
  SaveFailed: reviewCase({
    args: {
      save: fn<FlightActions['save']>(async ([leg]) => {
        if (leg.outcome === 'skipped') throw new Error('The flight changed on another device. Refresh before saving.');
      }),
    },
    play: async ({ canvasElement }) => {
      const dialog = await showReview(canvasElement);
      await userEvent.click(dialog.getByRole('button', { name: 'Skipped' }));
      await expect(await dialog.findByRole('alert')).toHaveTextContent('The flight changed on another device.');
    },
  }),
} satisfies Record<string, Story>;

export const Playground = { name: 'Flight detail', ...scenarios({
  ...examples,
  LimitedUpdates: { args: { updatesLimited: true } },
}, meta.args) };
