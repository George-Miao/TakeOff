import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent } from 'storybook/test';
import type { FlightActions } from '@shared/model';
import { FlightDetail } from '@/travel/FlightDetail';
import { actions, flight, instant, review } from './fixtures';
import { conflicting, diverted, diversion, taipei } from './flightCases';
import { FlightDialog, showSection } from './FlightDialog';
import { pending } from './store';

const overdue = flight({ date: '2026-06-14', departure: instant(-820), arrival: instant(-400) });
const showReview = (canvas: HTMLElement) => showSection(canvas, 'Did you take this flight?');

const meta = {
  title: 'Flights/Review',
  component: FlightDetail,
  render: (props) => <FlightDialog {...props} />,
  parameters: { layout: 'padded' },
  args: { ...actions({ flights: [overdue] }), flight: overdue },
  play: async ({ canvasElement }) => { await showReview(canvasElement); },
} satisfies Meta<typeof FlightDetail>;
export default meta;
type Story = StoryObj<typeof meta>;

export const PastArrival: Story = {};

export const PastServiceDay: Story = {
  args: { flight: { ...overdue, number: '', departure: undefined, arrival: undefined } },
};

export const MarkedForReview: Story = { args: { flight: review[0], flights: [review[0]] } };

export const ConflictingReports: Story = {
  args: { flight: taipei, reports: { [taipei.id]: conflicting } },
  globals: { viewport: { value: 'phone', isRotated: false } },
};

export const Diverted: Story = {
  args: { flight: diverted, reports: { [diverted.id]: [diversion] } },
};

export const SavingDecision: Story = {
  args: { save: fn<FlightActions['save']>(pending) },
  play: async ({ canvasElement }) => {
    const dialog = await showReview(canvasElement);
    const mark = dialog.getByRole('button', { name: 'Mark as arrived' });
    await userEvent.click(mark);
    await expect(mark).toBeDisabled();
  },
};

export const UnspecifiedSaveError: Story = {
  args: { save: fn<FlightActions['save']>(() => Promise.reject(null)) },
  play: async ({ canvasElement }) => {
    const dialog = await showReview(canvasElement);
    await userEvent.click(dialog.getByRole('button', { name: 'Canceled' }));
    await expect(await dialog.findByRole('alert')).toHaveTextContent('Unable to save your choice.');
  },
};

export const SaveFailed: Story = {
  args: {
    save: fn<FlightActions['save']>(async ([leg]) => {
      if (leg.outcome === 'skipped') throw new Error('The flight changed on another device. Refresh before saving.');
    }),
  },
  play: async ({ canvasElement }) => {
    const dialog = await showReview(canvasElement);
    await userEvent.click(dialog.getByRole('button', { name: 'Skipped' }));
    await expect(await dialog.findByRole('alert')).toHaveTextContent('The flight changed on another device.');
  },
};
