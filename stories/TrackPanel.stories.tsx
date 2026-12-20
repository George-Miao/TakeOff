import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { FlightActions, TrackInfo } from '@shared/model';
import { TrackPanel } from '@/components/TrackPanel';
import { flight, history, now, tracks } from './fixtures';
import { booked, completed, inFlight, recording } from './flightCases';
import { TrackCard } from './FlightFrames';
import type { Choice } from '../server/tracks/paths';
import { pending } from './store';
import { HttpResponse, http } from 'msw';
import { scenarios } from './scenarios';

const meta = {
  title: 'Components/Maps/Flight path',
  component: TrackPanel,
  render: (props) => <TrackCard {...props} />,
  parameters: { panel: 'inset' },
  args: { flight: completed, online: true, sync: fn<FlightActions['sync']>(async () => { }) },
} satisfies Meta<typeof TrackPanel>;
export default meta;
type Story = StoryObj<typeof meta>;

const manualTrack: TrackInfo & { remoteDisabled: true } = {
  state: 'ready',
  remoteDisabled: true,
  track: { source: 'KML', partial: false, paths: [[[40.64, -73.78], [52.3, -35.9], [51.47, -0.46]]] },
};

const attachment: Choice = {
  source: 'KML', key: 'file', reason: 'Recorded endpoints are far from the airports.', partial: true,
  paths: [[[-33.94, 151.18], [-35.06, 161.6], [-35.8, 168.2]]],
};

const examples = {
  BeforeDeparture: { args: { flight: booked } },
  WaitingForPosition: { args: { flight: inFlight, info: { state: 'recording' } } },
  LiveRecording: { args: { flight: inFlight, info: recording } },
  StaleRecording: { args: { flight: inFlight, info: tracks.recording } },
  RecordingOffline: { args: { flight: inFlight, info: recording, online: false } },
  ArchiveSearch: { args: { info: tracks.queued } },
  NoArchiveMatch: { args: { info: tracks.missing } },
  InterruptedSearch: { args: { info: tracks.failed } },
  Recorded: { args: { info: tracks.ready } },
  FullArchiveTrack: {
    args: {
      info: {
        state: 'ready',
        track: {
          source: 'adsb.lol', partial: false, distanceKm: 5_616.3,
          paths: [[
            [40.64, -73.78, now - 800 * 60_000],
            [46.6, -58.1, now - 703 * 60_000],
            [52.3, -35.9, now - 596 * 60_000],
            [54.2, -20.1, now - 513 * 60_000],
            [51.47, -0.46, now - 431 * 60_000],
          ]],
        },
      },
    },
  },
  PartialTrack: {
    args: { info: { state: 'ready', track: tracks.recording.track } },
    globals: { viewport: { value: 'phone', isRotated: false } },
  },
  ArchiveDisabled: { args: { info: manualTrack } },
  BeforeArchiveCoverage: { args: { flight: history[0], info: tracks.missing } },
  OfflineControls: {
    args: { info: tracks.ready, online: false },
    globals: { viewport: { value: 'narrow', isRotated: false } },
  },
  ArchiveCandidates: { args: { info: tracks.review } },
  PreviewPath: {
    args: { info: tracks.review },
    play: async ({ canvasElement }) => {
      const canvas = within(canvasElement);
      await userEvent.click(canvas.getAllByRole('button', { name: 'Preview path' })[0]);
      await expect(await canvas.findByRole('button', { name: 'Hide preview' })).toHaveAttribute('aria-expanded', 'true');
    },
  },
  FileWithoutIdentifiers: {
    args: {
      flight: flight({ number: 'NZ102', outcome: 'flown', date: '2026-06-14', from: 'SYD', to: 'AKL', departure: undefined, arrival: undefined }),
      info: { state: 'review', candidates: [attachment] },
    },
  },
  OfflineReview: {
    args: { info: tracks.review, online: false },
    globals: { viewport: { value: 'phone', isRotated: false } },
  },
  ConfirmNewSearch: {
    args: { info: tracks.review },
    play: async ({ canvasElement }) => {
      const canvas = within(canvasElement);
      await userEvent.click(canvas.getByRole('button', { name: 'Search archive again' }));
      await expect(await canvas.findByRole('button', { name: 'Discard and search' })).toBeEnabled();
    },
  },
  SavingSelection: {
    args: { info: tracks.review, sync: fn<FlightActions['sync']>(pending) },
    play: async ({ canvasElement }) => {
      const canvas = within(canvasElement);
      const choose = canvas.getAllByRole('button', { name: 'Use this track' })[0];
      await userEvent.click(choose);
      await expect(choose).toBeDisabled();
    },
  },
  ConfirmRemoval: {
    args: { info: tracks.ready },
    play: async ({ canvasElement }) => {
      const canvas = within(canvasElement);
      await userEvent.click(canvas.getByRole('button', { name: 'Remove track' }));
      await expect(await canvas.findByRole('button', { name: 'Remove' })).toBeEnabled();
    },
  },
  RetryInterruptedSearch: {
    args: { info: tracks.failed },
    play: async ({ canvasElement }) => {
      const canvas = within(canvasElement);
      await userEvent.click(canvas.getByRole('button', { name: 'Retry' }));
      await expect(await canvas.findByText('Search queued')).toBeVisible();
    },
  },
  ChoicesChanged: {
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
  },
  SyncInterrupted: {
    args: { info: tracks.queued, sync: fn<FlightActions['sync']>(() => Promise.reject(null)) },
    play: async ({ canvasElement }) => {
      const canvas = within(canvasElement);
      await userEvent.click(canvas.getByRole('button', { name: 'Skip track' }));
      await expect(await canvas.findByRole('alert')).toHaveTextContent('Cannot save the track. Reconnect and try again.');
    },
  },
  AttachGPX: {
    args: { info: tracks.missing },
    play: async ({ canvasElement }) => {
      const canvas = within(canvasElement);
      const xml = '<gpx><trk><trkseg><trkpt lat="40.64" lon="-73.78"/><trkpt lat="51.47" lon="-0.46"/></trkseg></trk></gpx>';
      const file = new File([xml], 'atlantic.gpx', { type: 'application/gpx+xml' });
      await userEvent.upload(canvas.getByLabelText('Flight track'), file);
      const replace = await canvas.findByRole('button', { name: 'Replace' });
      await waitFor(() => expect(replace).toBeEnabled());
    },
  },
  InvalidReplacement: {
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
  },
  FileTooLarge: {
    args: { info: tracks.missing },
    play: async ({ canvasElement }) => {
      const canvas = within(canvasElement);
      const padding = new Blob([' '.repeat(1024 * 1024)]);
      const file = new File(['<gpx>', ...Array<Blob>(8).fill(padding), '</gpx>'], 'large.gpx', { type: 'application/gpx+xml' });
      await userEvent.upload(canvas.getByLabelText('Flight track'), file);
      await expect(await canvas.findByRole('alert')).toHaveTextContent('Choose a file up to 8 MiB.');
    },
  },
} satisfies Record<string, Story>;

export const Playground = { name: 'Flight path', ...scenarios(examples, meta.args) };
