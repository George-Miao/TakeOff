import type { Meta, StoryObj } from '@storybook/react-vite';
import { RouteMap } from '@/travel/Board';
import { now, tracks } from './fixtures';
import { airborne, booked, completed, diverted, inFlight, recording } from './flightCases';
import { detailFrame } from './FlightFrames';
import { scenarios } from './scenarios';

const meta = {
  title: 'Components/Maps/Route map',
  component: RouteMap,
  parameters: { panel: 'full' },
  args: { flight: inFlight },
  render: (props) => (
    <div className="tf-detail" style={detailFrame}>
      <RouteMap {...props} />
    </div>
  ),
} satisfies Meta<typeof RouteMap>;
export default meta;
type Story = StoryObj<typeof meta>;

const examples = {
  DirectRoute: { args: { flight: booked } },
  RecordedPath: { args: { flight: completed, info: tracks.ready } },
  OceanGap: {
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
  },
  Diversion: { args: { flight: diverted, report: airborne } },
  NewerTrackFix: { args: { report: airborne, info: recording } },
  NewerProviderFix: {
    args: { report: { ...airborne, position: [50.5, -44.1, now] }, info: recording },
  },
  SingleFix: {
    args: {
      info: { state: 'recording', track: { source: 'adsb.lol', partial: true, paths: [[[50.1, -45, now - 60_000]]] } },
    },
  },
  StaleFix: {
    args: { report: { ...airborne, position: [49.7, -47.4, now - 10 * 60_000] } },
  },
  TimeUnknown: { args: { report: { ...airborne, position: [50.2, -44.8] } } },
  RecordingOnPhone: {
    args: { info: recording },
    globals: { viewport: { value: 'phone', isRotated: false } },
  },
} satisfies Record<string, Story>;

export const Playground = { name: 'Route map', ...scenarios(examples, meta.args) };
