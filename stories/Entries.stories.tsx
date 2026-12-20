import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { Entries } from '@/history/Entries';
import { connection, flight, history, id, onward, review } from './fixtures';
import { openDropdown, phone, select } from './scenes';
import { scenarios } from './scenarios';

const flights = [
  ...connection, ...review, ...onward,
  flight({ id: id(50), number: '', hidden: true, from: 'ZZZX', departure: undefined, arrival: undefined, notes: 'Café stop' }),
  { ...history[0], divertedTo: 'MAN' }, ...history.slice(1),
];

const meta = {
  title: 'Components/Logbook/Entries', component: Entries,
  args: { flights, inspect: fn(), edit: fn() },
  parameters: { panel: 'inset' },
  decorators: [(Story) => <div className="lb"><Story /></div>],
} satisfies Meta<typeof Entries>;
export default meta;
type Story = StoryObj<typeof meta>;

function filtered(label: string): Story {
  return { play: ({ canvasElement }) => select(canvasElement, 'Filter entries', label) };
}

const examples = {
  AllEntries: {},
  OnPhone: { globals: phone },
  FilterMenu: {
    async play({ canvasElement }) { await openDropdown(canvasElement, 'Filter entries'); },
  },
  Planned: filtered('Planned'),
  Arrived: filtered('Arrived'),
  NeedsReview: filtered('Review'),
  Canceled: filtered('Canceled'),
  Skipped: filtered('Skipped'),
  MissingNumber: filtered('No flight number'),
  MissingTimes: filtered('Missing times'),
  UnknownAirports: filtered('Unknown airports'),
  ByFlightAndCity: {
    async play({ canvasElement }) {
      const canvas = within(canvasElement);
      await userEvent.type(canvas.getByRole('searchbox'), 'BA178 London');
      await expect(canvas.getByRole('status')).toHaveTextContent(`4 of ${flights.length}`);
    },
  },
  AccentInsensitiveNotes: {
    async play({ canvasElement }) {
      const canvas = within(canvasElement);
      await userEvent.type(canvas.getByRole('searchbox'), 'cafe');
      await expect(canvas.getByRole('status')).toHaveTextContent(`1 of ${flights.length}`);
    },
  },
  NoResults: {
    async play({ canvasElement }) {
      const canvas = within(canvasElement);
      await userEvent.type(canvas.getByRole('searchbox'), 'no-such-flight');
      await expect(canvas.getByRole('button', { name: 'Clear filters' })).toBeVisible();
    },
  },
} satisfies Record<string, Story>;

export const Playground = { name: 'Entries', ...scenarios(examples, meta.args) };
