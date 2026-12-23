import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { Summary } from '@/history/Summary';
import { ownerRoutes } from '@/history/routes';
import { statistics } from '@shared/stats';
import type { Flight } from '@shared/model';
import { flight, history, id, tracks } from './fixtures';
import { logbooks } from './reportData';
import { narrow, phone, visible } from './scenes';
import { scenarios } from './scenarios';

const unknown = flight({
  id: id(250), number: '', from: 'ZZZX', to: 'ZZZY', outcome: 'flown', departure: undefined, arrival: undefined,
});

const noAircraft = history.map(({ aircraft, ...leg }) => leg);

function totals(flights: Flight[]) {
  return { stats: statistics(flights), routes: ownerRoutes(flights, {}) };
}

const meta = {
  title: 'Components/Logbook/Summary', component: Summary,
  args: { year: 'all', ...totals(history) },
  parameters: { panel: 'full' },
  decorators: [(Story) => <section className="lb map-page"><Story /></section>],
} satisfies Meta<typeof Summary>;
export default meta;
type Story = StoryObj<typeof meta>;

const PartialCoverage: Story = { args: totals([unknown, ...history.slice(0, 3)]) };

const examples = {
  Lifetime: {},
  FrequentFlyer: {
    args: totals(logbooks.Frequent),
    async play({ canvasElement }) {
      const airports = within(within(canvasElement).getByRole('list', { name: 'Top airports' }));
      await visible(airports.getByRole('img', { name: 'United Kingdom' }));
    },
  },
  FrequentFlyerOnPhone: { args: totals(logbooks.Frequent), globals: phone },
  SingleArrival: { args: totals([history[0]]) },
  Empty: { args: totals([]) },
  UnknownCoverage: { args: totals([unknown]) },
  PartialCoverage,
  RoutesInsteadOfAircraft: { args: totals(noAircraft) },
  ScheduledTimesOnly: { args: totals(history.filter((leg) => !leg.actualArrival)) },
  EveryArrivalDelayed: { args: totals(history.filter((_, i) => i % 6 === 2 || i % 6 === 4)) },
  NoDelays: { args: totals(history.filter((_, i) => i % 6 === 0)) },
  Diversion: { args: totals([{ ...history[0], divertedTo: 'MAN' }]) },
  WithTracks: {
    args: { routes: ownerRoutes(history, { [id(100)]: tracks.ready, [id(115)]: tracks.ready }) },
  },
  OnPhone: { globals: phone },
  NarrowCoverage: {
    args: PartialCoverage.args,
    globals: narrow,
    async play({ canvasElement }) {
      const totals = within(within(canvasElement).getByRole('region', { name: 'Travel totals' }));
      await expect(totals.getAllByText('3/4 flights')).toHaveLength(2);
    },
  },
} satisfies Record<string, Story>;

export const Playground = { name: 'Summary', ...scenarios(examples, meta.args) };
