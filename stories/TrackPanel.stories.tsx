import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import type { FlightActions, TrackInfo } from '@shared/model';
import { TrackPanel } from '@/components/TrackPanel';
import { history, now, tracks } from './fixtures';
import { booked, completed, inFlight, recording } from './flightCases';
import { TrackCard } from './FlightFrames';

const meta = {
  title: 'Tracking/Flight path',
  component: TrackPanel,
  render: (props) => <TrackCard {...props} />,
  parameters: { layout: 'padded' },
  args: { flight: completed, online: true, sync: fn<FlightActions['sync']>(async () => { }) },
} satisfies Meta<typeof TrackPanel>;
export default meta;
type Story = StoryObj<typeof meta>;

export const BeforeDeparture: Story = { args: { flight: booked } };

export const WaitingForPosition: Story = { args: { flight: inFlight, info: { state: 'recording' } } };

export const LiveRecording: Story = { args: { flight: inFlight, info: recording } };

export const StaleRecording: Story = { args: { flight: inFlight, info: tracks.recording } };

export const RecordingOffline: Story = { args: { flight: inFlight, info: recording, online: false } };

export const ArchiveSearch: Story = { args: { info: tracks.queued } };

export const NoArchiveMatch: Story = { args: { info: tracks.missing } };

export const InterruptedSearch: Story = { args: { info: tracks.failed } };

export const Recorded: Story = { args: { info: tracks.ready } };

export const FullArchiveTrack: Story = {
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
};

export const PartialTrack: Story = {
  args: { info: { state: 'ready', track: tracks.recording.track } },
  globals: { viewport: { value: 'phone', isRotated: false } },
};

const manualTrack: TrackInfo & { remoteDisabled: true } = {
  state: 'ready',
  remoteDisabled: true,
  track: { source: 'KML', partial: false, paths: [[[40.64, -73.78], [52.3, -35.9], [51.47, -0.46]]] },
};

export const ArchiveDisabled: Story = { args: { info: manualTrack } };

export const BeforeArchiveCoverage: Story = { args: { flight: history[0], info: tracks.missing } };

export const OfflineControls: Story = {
  args: { info: tracks.ready, online: false },
  globals: { viewport: { value: 'narrow', isRotated: false } },
};
