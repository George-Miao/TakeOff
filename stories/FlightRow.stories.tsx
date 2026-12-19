import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { FlightRow } from '@/travel/Board';
import { flight, id, instant, now, report, review } from './fixtures';
import { airportBoard, booked, codeshare, completed, taipei, overnightDelay } from './flightCases';
import { scenarios } from './scenarios';

const meta = {
  title: 'Components/Flights/Flight row',
  component: FlightRow,
  parameters: { layout: 'padded' },
  args: { flight: booked, now, open: fn(), current: false, match: false },
  decorators: [
    (Story) => (
      <div className="panel tf-timeline tf-review-list" style={{ maxWidth: 1024, marginInline: 'auto' }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof FlightRow>;
export default meta;
type Story = StoryObj<typeof meta>;

const examples = {
  Timetable: {},
  SearchMatch: { args: { flight: taipei, reports: [airportBoard], match: true } },
  PhoneMatch: {
    args: { flight: codeshare, reports: [report({ status: 'scheduled', gate: '8' })], match: true },
    globals: { viewport: { value: 'phone', isRotated: false } },
  },
  CurrentLeg: { args: { reports: [overnightDelay], current: true } },
  SavedOutcomes: {
    render: ({ now, open }) => (
      <>
        <FlightRow flight={completed} now={now} open={open} />
        {review.map((leg) => <FlightRow key={leg.id} flight={leg} now={now} open={open} />)}
      </>
    ),
  },
  ReportAndDecision: {
    render: ({ now, open }) => (
      <>
        <FlightRow flight={{ ...taipei, outcome: 'skipped' }} reports={[airportBoard]} now={now} open={open} />
        <FlightRow flight={{ ...booked, outcome: 'canceled' }} reports={[report({ status: 'canceled' })]} now={now} open={open} />
      </>
    ),
  },
  DateLineBothWays: {
    render: ({ now, open }) => (
      <>
        <FlightRow
          flight={flight({ number: 'OL125', from: 'APW', to: 'PPG', date: '2026-06-16', departure: instant(60), arrival: instant(100) })}
          now={now}
          open={open}
        />
        <FlightRow
          flight={flight({ id: id(2), number: 'OL126', from: 'PPG', to: 'APW', departure: instant(170), arrival: instant(210) })}
          now={now}
          open={open}
        />
      </>
    ),
  },
  MissingTimes: {
    args: { flight: flight({ number: '', departure: undefined, arrival: undefined }), reports: [report({ status: 'unknown' })] },
    globals: { viewport: { value: 'narrow', isRotated: false } },
  },
} satisfies Record<string, Story>;

export const Playground = { name: 'Flight row', ...scenarios(examples) };
