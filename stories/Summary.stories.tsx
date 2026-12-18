import type { Meta, StoryObj } from '@storybook/react-vite';
import { Summary } from '@/history/Summary';
import { ownerRoutes } from '@/history/routes';
import { statistics } from '@shared/stats';
import type { Flight } from '@shared/model';
import { flight, history, id, tracks } from './fixtures';
import { narrow, phone } from './scenes';

const unknown = flight({
  id: id(250), number: '', from: 'ZZZX', to: 'ZZZY', outcome: 'flown', departure: undefined, arrival: undefined,
});
const noAircraft = history.map(({ aircraft, ...leg }) => leg);
function totals(flights: Flight[]) {
  return { stats: statistics(flights), routes: ownerRoutes(flights, {}) };
}
const meta = {
  title: 'Logbook/Summary', component: Summary,
  args: { year: 'all', ...totals(history) },
  decorators: [(Story) => <main className="wrap main"><section className="lb map-page"><Story /></section></main>],
} satisfies Meta<typeof Summary>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Lifetime: Story = {};
export const SingleArrival: Story = { args: totals([history[0]]) };
export const Empty: Story = { args: totals([]) };
export const UnknownCoverage: Story = { args: totals([unknown]) };
export const PartialCoverage: Story = { args: totals([unknown, ...history.slice(0, 3)]) };
export const RoutesInsteadOfAircraft: Story = { args: totals(noAircraft) };
export const ScheduledTimesOnly: Story = { args: totals(history.filter((leg) => !leg.actualArrival)) };
export const EveryArrivalDelayed: Story = { args: totals(history.filter((_, i) => i % 6 === 2 || i % 6 === 4)) };
export const NoDelays: Story = { args: totals(history.filter((_, i) => i % 6 === 0)) };
export const Diversion: Story = { args: totals([{ ...history[0], divertedTo: 'MAN' }]) };
export const WithTracks: Story = {
  args: { routes: ownerRoutes(history, { [id(100)]: tracks.ready, [id(115)]: tracks.ready }), measured: { flights: 2, km: 11242 } },
};
export const OnPhone: Story = { globals: phone };
export const NarrowCoverage: Story = { args: PartialCoverage.args, globals: narrow };
