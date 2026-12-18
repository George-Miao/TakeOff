import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent, within } from 'storybook/test';
import { FlightDetail } from '@/travel/FlightDetail';
import { actions, connection, flight, id, instant, report, tracks } from './fixtures';
import { airborne, booked, codeshare, completed, conditions, inFlight, recording } from './flightCases';
import { FlightDialog, showSection } from './FlightDialog';

const meta = {
  title: 'Flights/Detail',
  component: FlightDetail,
  render: (props) => <FlightDialog {...props} />,
  parameters: { layout: 'padded' },
  args: { ...actions({ flights: [booked] }), flight: booked },
} satisfies Meta<typeof FlightDetail>;
export default meta;
type Story = StoryObj<typeof meta>;

export const ScheduledRunways: Story = {};

export const Codeshare: Story = {
  args: { flight: codeshare, reports: { [codeshare.id]: [report({ aircraft: 'Boeing 747-8', registration: 'HL0001' })] } },
  play: async ({ canvasElement }) => { await showSection(canvasElement, 'Korean Air'); },
};

export const InTheAir: Story = {
  args: { flight: inFlight, reports: { [inFlight.id]: [airborne] }, tracks: { [inFlight.id]: recording } },
};

export const EquipmentChange: Story = {
  args: {
    flight: booked,
    reports: { [booked.id]: [report({ aircraft: 'Airbus A350-1000', registration: 'G-DEMO', gate: '21' }), conditions] },
  },
  play: async ({ canvasElement }) => { await showSection(canvasElement, 'British Airways'); },
};

export const GateToGate: Story = {
  args: { flight: completed, tracks: { [completed.id]: tracks.ready } },
};

export const RunwayEventsOnly: Story = {
  args: {
    flight: flight({
      date: '2026-06-14', outcome: 'flown', number: '', departure: undefined, arrival: undefined,
      takeoff: completed.takeoff, landing: completed.landing,
    }),
    tracks: { [completed.id]: tracks.missing },
  },
};

export const OvernightDiversion: Story = {
  args: {
    flight: {
      ...completed, divertedTo: 'CDG', departure: instant(-1_230), arrival: instant(-795),
      scheduledTakeoff: instant(-1_203), scheduledLanding: instant(-810), actualDeparture: instant(-1_215),
      takeoff: instant(-1_190), landing: instant(-770), actualArrival: instant(-758),
    },
  },
  globals: { viewport: { value: 'phone', isRotated: false } },
};

export const Offline: Story = {
  args: {
    flight: inFlight, online: false, reports: { [inFlight.id]: [airborne, conditions] }, tracks: { [inFlight.id]: recording },
  },
};

const privateTrip = [{ ...connection[0], hidden: true }, { ...connection[1], muted: true }];

export const HiddenAndMutedTrip: Story = {
  args: { flight: privateTrip[0], flights: privateTrip },
  globals: { viewport: { value: 'narrow', isRotated: false } },
  play: async ({ canvasElement }) => { await showSection(canvasElement, /^Trip/); },
};

export const ShareTrip: Story = {
  args: { flight: connection[1], flights: connection },
  async play({ canvasElement }) {
    const panel = await showSection(canvasElement, /^Trip/);
    await userEvent.click(panel.getByRole('button', { name: 'Share trip' }));
    const dialog = within(await within(canvasElement.ownerDocument.body).findByRole('dialog', { name: 'Share trip' }));
    await userEvent.click(await dialog.findByRole('button', { name: 'Create link' }));
    await dialog.findByRole('textbox', { name: 'Trip link' });
  },
};

export const PossibleConnections: Story = {
  args: {
    flights: [
      flight({ id: id(3), number: 'B6011', from: 'BOS', to: 'JFK', departure: instant(-90), arrival: instant(-20) }),
      booked,
      { ...connection[1], tripId: undefined },
    ],
  },
  play: async ({ canvasElement }) => { await showSection(canvasElement, /^Trip/); },
};

export const CanceledWithoutTrack: Story = {
  args: { flight: { ...booked, outcome: 'canceled' } },
  play: async ({ canvasElement }) => { await showSection(canvasElement, /^Trip/); },
};

export const NotInLogbook: Story = { args: { flights: [] } };
