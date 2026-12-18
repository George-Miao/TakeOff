import type { Meta, StoryObj } from '@storybook/react-vite';
import { within } from 'storybook/test';
import { Owner } from '@/pages/Owner';
import { Flights } from '@/pages/Flights';
import { connection, flight, history, id, instant, now, onward, report, review, tracks } from './fixtures';
import { narrow, phone, scene, tablet, visible } from './scenes';

const meta = {
  title: 'Views/Flights', component: Owner, subcomponents: { Flights },
  parameters: { session: {} },
} satisfies Meta<typeof Owner>;
export default meta;
type Story = StoryObj<typeof meta>;

export const NextTrip: Story = {
  async play({ canvasElement }) {
    const canvas = within(canvasElement);
    await visible(await canvas.findByRole('heading', { name: 'Next trip' }));
    await visible(canvas.getByText((_, node) => node?.textContent === '1h 35m at LHR', { selector: 'b' }));
  },
};
export const OnPhone: Story = { globals: phone };
export const OnTablet: Story = { globals: tablet };
export const FirstFlight = scene({ flights: [] });
export const ReturningTraveller = scene({ flights: history });
export const SingleFlight = scene({ flights: [flight()] });
export const HiddenAndMuted = {
  ...scene({ flights: connection.map((leg) => ({ ...leg, hidden: true, muted: true })) }), globals: narrow,
};
export const MissingSchedule = scene({ flights: [flight({ number: '', departure: undefined, arrival: undefined })], data: { reports: {} } });
export const LongHaul = scene({ flights: onward });
export const NoLiveData = scene({ data: { reports: {}, usage: { provider: 'FlightAware', enabled: false, used: 0, limit: 500 } } });
export const Boarding = scene({
  flights: [{ ...connection[0], departure: instant(19), arrival: instant(439) }, connection[1]],
  data: { reports: { [id(1)]: [report({ status: 'boarding', terminal: '8', gate: '22A' })] } },
});
export const DelayedConnection = scene({
  data: { reports: { [id(1)]: [report({ status: 'delayed', gate: '7', departure: instant(215), arrival: instant(650) })] } },
});
export const InTheAir = scene({
  flights: [flight({ departure: instant(-210), arrival: instant(210) })],
  data: {
    reports: { [id(1)]: [report({ status: 'airborne', position: [52.8, -37, now], actualDeparture: instant(-215), takeoff: instant(-205) })] },
    tracks: { [id(1)]: tracks.recording },
  },
});
export const BetweenLegs = scene({
  flights: [
    { ...connection[0], outcome: 'flown', departure: instant(-450), arrival: instant(-30) },
    { ...connection[1], departure: instant(65), arrival: instant(140) },
  ],
});
export const ReviewAndCancellations = scene({ flights: review });
export const MixedOutcomes = scene({ flights: [...connection, ...onward, ...review] });
export const Disruption = scene({
  flights: [...connection, ...onward],
  data: { reports: { [id(1)]: [report({ status: 'canceled' })], [id(2)]: [report({ status: 'uncertain' })] } },
});
export const Overdue = scene({
  flights: [flight({ departure: instant(-1100), arrival: instant(-780), date: '2026-06-14' })], data: { reports: {} },
});
export const NotificationsUnavailable = scene({
  data: { health: { alerts: false, publicKey: '', message: 'Flight updates are paused until the monthly allowance resets.' } },
});
