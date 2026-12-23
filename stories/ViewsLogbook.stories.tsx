import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { paths } from '@shared/navigation';
import { Owner } from '@/pages/Owner';
import { Logbook } from '@/pages/Logbook';
import { connection, history, id, onward, review, tracks } from './fixtures';
import { logbooks } from './reportData';
import { narrow, phone, scene, select, tablet, visible } from './scenes';
import { scenarios } from './scenarios';

const meta = {
  title: 'Views/Logbook', component: Owner, subcomponents: { Logbook },
  parameters: { path: paths.logbook, session: {} },
} satisfies Meta<typeof Owner>;
export default meta;
type Story = StoryObj<typeof meta>;

const Empty = scene({ flights: [] });
const frequent = scene({ flights: logbooks.Frequent });

const examples = {
  FrequentFlyer: {
    ...frequent,
    async play({ canvasElement }) {
      const canvas = within(canvasElement);
      const header = await canvas.findByRole('region', { name: 'Flight map and totals' });
      await expect(header).toHaveTextContent(/\b[1-9]\d{2,}% To the Moon/);
      await visible(canvas.getByRole('group', { name: 'Monthly activity' }));
      await visible(canvas.getByText('2025 total'));
      await visible(canvas.getByRole('img', { name: /of ranked flights/ }));
    },
  },
  Lifetime: {},
  RecordDetails: {
    ...frequent,
    async play({ canvasElement }) {
      const canvas = within(canvasElement);
      await userEvent.click(await canvas.findByRole('button', { name: /Longest flight/ }));
      await visible(await within(canvasElement.ownerDocument.body).findByRole('heading', { name: /QF11/ }));
    },
  },
  PartialCoverage: scene({ flights: logbooks.PartialCoverage }),
  NoArrivalTimes: scene({ flights: logbooks.NoArrivalTimes }),
  Empty,
  NoArrivals: scene({ flights: [...connection, ...review] }),
  FirstArrival: scene({ flights: [history[0]] }),
  AllOutcomes: scene({ flights: [...connection, ...review, ...history, ...onward] }),
  MissingAirportData: scene({ flights: [{ ...history[1], to: 'ZZZX' }, ...history.slice(2, 4)] }),
  WithTracks: {
    ...scene({ data: { tracks: { [id(100)]: tracks.ready, [id(115)]: tracks.ready, [id(130)]: tracks.recording } } }),
    async play({ canvasElement }) {
      const header = await within(canvasElement).findByRole('region', { name: 'Flight map and totals' });
      await expect(header).toHaveTextContent('3.46× Around Earth');
      await expect(header).toHaveTextContent('36% To the Moon');
      await expect(header).not.toHaveTextContent('Recorded distance');
    },
  },
  SelectedYear: {
    ...frequent,
    async play({ canvasElement }) {
      await select(canvasElement, 'Statistics period', '2025');
      const canvas = within(canvasElement);
      const header = within(await canvas.findByRole('region', { name: 'Flight map and totals' }));
      await visible(await header.findByText('Great-circle distance'));
      await visible(header.getByText('Air Time'));
      await visible(await canvas.findByRole('button', { name: /Sep 2025: 7 flights, 2024:/ }));
    },
  },
  FutureYear: {
    async play({ canvasElement }) {
      await select(canvasElement, 'Statistics period', '2027');
      await visible(await within(canvasElement).findByText('A sky unwritten'));
    },
  },
  OnPhone: { ...frequent, globals: phone },
  OnTablet: { ...frequent, globals: tablet },
  OnSmallPhone: { ...frequent, globals: narrow },
  EmptyOnSmallPhone: { ...Empty, globals: narrow },
} satisfies Record<string, Story>;

export const Playground = { name: 'Logbook', ...scenarios(examples) };
