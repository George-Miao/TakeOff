import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { Entries } from '@/history/Entries';
import { connection, flight, history, id, onward, review } from './fixtures';
import { openDropdown, phone, select } from './scenes';

const flights = [
  ...connection, ...review, ...onward,
  flight({ id: id(50), number: '', hidden: true, from: 'ZZZX', departure: undefined, arrival: undefined, notes: 'Café stop' }),
  { ...history[0], divertedTo: 'MAN' }, ...history.slice(1),
];
const meta = {
  title: 'Logbook/Entries', component: Entries,
  args: { flights, inspect: fn(), edit: fn() },
  decorators: [(Story) => <main className="wrap main"><div className="lb"><Story /></div></main>],
} satisfies Meta<typeof Entries>;
export default meta;
type Story = StoryObj<typeof meta>;
function filtered(label: string): Story {
  return { play: ({ canvasElement }) => select(canvasElement, 'Filter entries', label) };
}
export const AllEntries: Story = {};
export const OnPhone: Story = { globals: phone };
export const FilterMenu: Story = {
  async play({ canvasElement }) { await openDropdown(canvasElement, 'Filter entries'); },
};
export const Planned = filtered('Planned');
export const Arrived = filtered('Arrived');
export const NeedsReview = filtered('Review');
export const Canceled = filtered('Canceled');
export const Skipped = filtered('Skipped');
export const MissingNumber = filtered('No flight number');
export const MissingTimes = filtered('Missing times');
export const UnknownAirports = filtered('Unknown airports');
export const ByFlightAndCity: Story = {
  async play({ canvasElement }) {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByRole('searchbox'), 'BA178 London');
    await expect(canvas.getByRole('status')).toHaveTextContent(`4 of ${flights.length}`);
  },
};
export const AccentInsensitiveNotes: Story = {
  async play({ canvasElement }) {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByRole('searchbox'), 'cafe');
    await expect(canvas.getByRole('status')).toHaveTextContent(`1 of ${flights.length}`);
  },
};
export const NoResults: Story = {
  async play({ canvasElement }) {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByRole('searchbox'), 'no-such-flight');
    await expect(canvas.getByRole('button', { name: 'Clear filters' })).toBeVisible();
  },
};
