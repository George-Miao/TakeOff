import type { Meta, StoryObj } from '@storybook/react-vite';
import { http, HttpResponse } from 'msw';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { FlightActions } from '@shared/model';
import { TrackPanel } from '@/components/TrackPanel';
import { tracks } from './fixtures';
import { completed } from './flightCases';
import { TrackCard } from './FlightFrames';

const meta = {
  title: 'Tracking/Track changes',
  component: TrackPanel,
  render: (props) => <TrackCard {...props} />,
  parameters: { layout: 'padded' },
  args: { flight: completed, info: tracks.missing, online: true, sync: fn<FlightActions['sync']>(async () => { }) },
} satisfies Meta<typeof TrackPanel>;
export default meta;
type Story = StoryObj<typeof meta>;

export const ConfirmRemoval: Story = {
  args: { info: tracks.ready },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Remove track' }));
    await expect(await canvas.findByRole('button', { name: 'Remove' })).toBeEnabled();
  },
};

export const RetryInterruptedSearch: Story = {
  args: { info: tracks.failed },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Retry' }));
    await expect(await canvas.findByText('Search queued')).toBeVisible();
  },
};

export const ChoicesChanged: Story = {
  args: { info: tracks.review },
  parameters: {
    msw: {
      handlers: {
        expiredChoice: http.post('*/api/tracks/:id', () => HttpResponse.json(
          { error: 'Track choices have changed. Refresh and choose again.' }, { status: 409 },
        )),
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getAllByRole('button', { name: 'Use this track' })[0]);
    await expect(await canvas.findByRole('alert')).toHaveTextContent('Track choices have changed.');
  },
};

export const SyncInterrupted: Story = {
  args: { info: tracks.queued, sync: fn<FlightActions['sync']>(() => Promise.reject(null)) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Skip track' }));
    await expect(await canvas.findByRole('alert')).toHaveTextContent('Cannot save the track. Reconnect and try again.');
  },
};

export const AttachGPX: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const xml = '<gpx><trk><trkseg><trkpt lat="40.64" lon="-73.78"/><trkpt lat="51.47" lon="-0.46"/></trkseg></trk></gpx>';
    const file = new File([xml], 'atlantic.gpx', { type: 'application/gpx+xml' });
    await userEvent.upload(canvas.getByLabelText('Flight track'), file);
    const replace = await canvas.findByRole('button', { name: 'Replace' });
    await waitFor(() => expect(replace).toBeEnabled());
  },
};

export const InvalidReplacement: Story = {
  args: { info: tracks.ready },
  parameters: {
    msw: {
      handlers: {
        invalidKml: http.post('*/api/tracks/:id', () => HttpResponse.json(
          { error: 'The KML line has no coordinates.' }, { status: 400 },
        )),
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const file = new File(['<kml><LineString/></kml>'], 'empty.kml', { type: 'application/vnd.google-earth.kml+xml' });
    await userEvent.upload(canvas.getByLabelText('Flight track'), file);
    await expect(await canvas.findByRole('alert')).toHaveTextContent('The KML line has no coordinates.');
  },
};

export const FileTooLarge: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const padding = new Blob([' '.repeat(1024 * 1024)]);
    const file = new File(['<gpx>', ...Array<Blob>(8).fill(padding), '</gpx>'], 'large.gpx', { type: 'application/gpx+xml' });
    await userEvent.upload(canvas.getByLabelText('Flight track'), file);
    await expect(await canvas.findByRole('alert')).toHaveTextContent('Choose a file up to 8 MiB.');
  },
};
