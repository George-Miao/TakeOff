import type { Meta, StoryObj } from '@storybook/react-vite';
import { within } from 'storybook/test';
import { paths } from '@shared/navigation';
import { Owner } from '@/pages/Owner';
import { Logbook } from '@/pages/Logbook';
import { connection, history, id, onward, review, tracks } from './fixtures';
import { narrow, phone, scene, select, tablet, visible } from './scenes';

const meta = {
  title: 'Views/Logbook', component: Owner, subcomponents: { Logbook },
  parameters: { path: paths.logbook, session: {} },
} satisfies Meta<typeof Owner>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Lifetime: Story = {};
export const Empty = scene({ flights: [] });
export const NoArrivals = scene({ flights: [...connection, ...review] });
export const FirstArrival = scene({ flights: [history[0]] });
export const AllOutcomes = scene({ flights: [...connection, ...review, ...history, ...onward] });
export const MissingAirportData = scene({ flights: [{ ...history[1], to: 'ZZZX' }, ...history.slice(2, 4)] });
export const RecordedDistances = scene({
  data: { tracks: { [id(100)]: tracks.ready, [id(115)]: tracks.ready, [id(130)]: tracks.recording } },
});
export const SelectedYear: Story = {
  async play({ canvasElement }) {
    await select(canvasElement, 'Statistics period', '2025');
    await visible(await within(canvasElement).findByText('12', { selector: '.lb-totals strong' }));
  },
};
export const FutureYear: Story = {
  async play({ canvasElement }) {
    await select(canvasElement, 'Statistics period', '2027');
    await visible(await within(canvasElement).findByText('A sky unwritten'));
  },
};
export const OnPhone: Story = { globals: phone };
export const OnTablet: Story = { globals: tablet };
export const EmptyOnSmallPhone: Story = { ...Empty, globals: narrow };
