import type { Meta, StoryObj } from '@storybook/react-vite';
import { RouteMap } from '@/travel/Board';
import { now, tracks } from './fixtures';
import { airborne, booked, completed, diverted, inFlight, recording } from './flightCases';
import { detailFrame } from './FlightFrames';

const meta = {
  title: 'Tracking/Route map',
  component: RouteMap,
  parameters: { layout: 'padded' },
  args: { flight: inFlight },
  render: (props) => (
    <div className="tf-detail" style={detailFrame}>
      <RouteMap {...props} />
    </div>
  ),
} satisfies Meta<typeof RouteMap>;
export default meta;
type Story = StoryObj<typeof meta>;

export const DirectRoute: Story = { args: { flight: booked } };

export const RecordedPath: Story = { args: { flight: completed, info: tracks.ready } };

export const OceanGap: Story = {
  args: {
    flight: completed,
    info: {
      state: 'ready',
      track: {
        source: 'adsb.lol',
        partial: true,
        paths: [
          [[40.64, -73.78], [41.25, -71.7], [42.37, -66.35]],
          [[43.15, -63.12], [43.6, -61.01]],
          [[51.63, -8.92], [51.47, -0.46]],
        ],
      },
    },
  },
};

export const Diversion: Story = { args: { flight: diverted, report: airborne } };

export const NewerTrackFix: Story = { args: { report: airborne, info: recording } };

export const NewerProviderFix: Story = {
  args: { report: { ...airborne, position: [50.5, -44.1, now] }, info: recording },
};

export const SingleFix: Story = {
  args: {
    info: { state: 'recording', track: { source: 'adsb.lol', partial: true, paths: [[[50.1, -45, now - 60_000]]] } },
  },
};

export const StaleFix: Story = {
  args: { report: { ...airborne, position: [49.7, -47.4, now - 10 * 60_000] } },
};

export const TimeUnknown: Story = { args: { report: { ...airborne, position: [50.2, -44.8] } } };

export const RecordingOnPhone: Story = {
  args: { info: recording },
  globals: { viewport: { value: 'phone', isRotated: false } },
};
