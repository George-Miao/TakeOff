import type { Meta, StoryObj } from '@storybook/react-vite';
import { within } from 'storybook/test';
import { paths } from '@shared/navigation';
import { Owner } from '@/pages/Owner';
import { Logbook } from '@/pages/Logbook';
import { connection, history, id, onward, review, tracks } from './fixtures';
import { narrow, phone, scene, select, tablet, visible } from './scenes';
import { scenarios } from './scenarios';

const meta = {
  title: 'Views/Logbook', component: Owner, subcomponents: { Logbook },
  parameters: { path: paths.logbook, session: {} },
} satisfies Meta<typeof Owner>;
export default meta;
type Story = StoryObj<typeof meta>;

const Empty = scene({ flights: [] });

const examples = {
  Lifetime: {},
  Empty,
  NoArrivals: scene({ flights: [...connection, ...review] }),
  FirstArrival: scene({ flights: [history[0]] }),
  AllOutcomes: scene({ flights: [...connection, ...review, ...history, ...onward] }),
  MissingAirportData: scene({ flights: [{ ...history[1], to: 'ZZZX' }, ...history.slice(2, 4)] }),
  RecordedDistances: scene({
    data: { tracks: { [id(100)]: tracks.ready, [id(115)]: tracks.ready, [id(130)]: tracks.recording } },
  }),
  SelectedYear: {
    async play({ canvasElement }) {
      await select(canvasElement, 'Statistics period', '2025');
      await visible(await within(canvasElement).findByText('12', { selector: '.lb-totals strong' }));
    },
  },
  FutureYear: {
    async play({ canvasElement }) {
      await select(canvasElement, 'Statistics period', '2027');
      await visible(await within(canvasElement).findByText('A sky unwritten'));
    },
  },
  OnPhone: { globals: phone },
  OnTablet: { globals: tablet },
  EmptyOnSmallPhone: { ...Empty, globals: narrow },
} satisfies Record<string, Story>;

export const Playground = { name: 'Logbook', ...scenarios(examples) };
