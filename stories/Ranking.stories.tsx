import type { Meta, StoryObj } from '@storybook/react-vite';
import { statistics } from '@shared/stats';
import { Ranking } from '@/history/Summary';
import { history } from './fixtures';
import { logbooks } from './reportData';
import { narrow } from './scenes';
import { scenarios } from './scenarios';

const { routes, airports } = statistics(history);
const meta = {
  title: 'Components/Logbook/Ranking', component: Ranking,
  parameters: { layout: 'padded' },
  decorators: [(Story) => <div className="lb" style={{ maxWidth: 540 }}><Story /></div>],
  args: { title: 'Top routes', rows: routes },
} satisfies Meta<typeof Ranking>;
export default meta;
type Story = StoryObj<typeof meta>;

const examples = {
  Routes: {},
  Airports: { args: { title: 'Top airports', rows: airports } },
  International: { args: { title: 'Top airports', rows: statistics(logbooks.Frequent).airports } },
  SingleRoute: { args: { rows: routes.slice(0, 1) } },
  Empty: { args: { rows: [] } },
  SmallPhone: { args: { title: 'Top airports', rows: airports }, globals: narrow },
} satisfies Record<string, Story>;

export const Playground = { name: 'Ranking', ...scenarios(examples, meta.args) };
