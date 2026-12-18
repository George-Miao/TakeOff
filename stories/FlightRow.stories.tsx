import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { FlightRow } from '@/travel/Board';
import { flight, id, instant, now, report, review } from './fixtures';
import { airportBoard, booked, codeshare, completed, taipei, overnightDelay } from './flightCases';

const meta = {
  title: 'Flights/Row',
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

export const Timetable: Story = {};

export const SearchMatch: Story = { args: { flight: taipei, reports: [airportBoard], match: true } };

export const PhoneMatch: Story = {
  args: { flight: codeshare, reports: [report({ status: 'scheduled', gate: '8' })], match: true },
  globals: { viewport: { value: 'phone', isRotated: false } },
};

export const CurrentLeg: Story = { args: { reports: [overnightDelay], current: true } };

export const SavedOutcomes: Story = {
  render: ({ now, open }) => (
    <>
      <FlightRow flight={completed} now={now} open={open} />
      {review.map((leg) => <FlightRow key={leg.id} flight={leg} now={now} open={open} />)}
    </>
  ),
};

export const ReportAndDecision: Story = {
  render: ({ now, open }) => (
    <>
      <FlightRow flight={{ ...taipei, outcome: 'skipped' }} reports={[airportBoard]} now={now} open={open} />
      <FlightRow flight={{ ...booked, outcome: 'canceled' }} reports={[report({ status: 'canceled' })]} now={now} open={open} />
    </>
  ),
};

export const DateLineBothWays: Story = {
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
};

export const MissingTimes: Story = {
  args: { flight: flight({ number: '', departure: undefined, arrival: undefined }), reports: [report({ status: 'unknown' })] },
  globals: { viewport: { value: 'narrow', isRotated: false } },
};
