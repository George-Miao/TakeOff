import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { FlightActions } from '@shared/model';
import type { Choice } from '../server/tracks/paths';
import { TrackPanel } from '@/components/TrackPanel';
import { flight, tracks } from './fixtures';
import { completed } from './flightCases';
import { TrackCard } from './FlightFrames';
import { pending } from './store';

const meta = {
  title: 'Tracking/Track review',
  component: TrackPanel,
  render: (props) => <TrackCard {...props} />,
  parameters: { layout: 'padded' },
  args: { flight: completed, info: tracks.review, online: true, sync: fn<FlightActions['sync']>(async () => { }) },
} satisfies Meta<typeof TrackPanel>;
export default meta;
type Story = StoryObj<typeof meta>;

export const ArchiveCandidates: Story = {};

export const PreviewPath: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getAllByRole('button', { name: 'Preview path' })[0]);
    await expect(await canvas.findByRole('button', { name: 'Hide preview' })).toHaveAttribute('aria-expanded', 'true');
  },
};

const attachment: Choice = {
  source: 'KML', key: 'file', reason: 'Recorded endpoints are far from the airports.', partial: true,
  paths: [[[-33.94, 151.18], [-35.06, 161.6], [-35.8, 168.2]]],
};

export const FileWithoutIdentifiers: Story = {
  args: {
    flight: flight({ number: 'NZ102', outcome: 'flown', date: '2026-06-14', from: 'SYD', to: 'AKL', departure: undefined, arrival: undefined }),
    info: { state: 'review', candidates: [attachment] },
  },
};

export const OfflineReview: Story = {
  args: { online: false },
  globals: { viewport: { value: 'phone', isRotated: false } },
};

export const ConfirmNewSearch: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Search archive again' }));
    await expect(await canvas.findByRole('button', { name: 'Discard and search' })).toBeEnabled();
  },
};

export const SavingSelection: Story = {
  args: { sync: fn<FlightActions['sync']>(pending) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const choose = canvas.getAllByRole('button', { name: 'Use this track' })[0];
    await userEvent.click(choose);
    await expect(choose).toBeDisabled();
  },
};
