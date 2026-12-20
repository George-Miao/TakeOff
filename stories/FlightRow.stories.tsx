import type { ComponentProps } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { FlightRow } from '@/travel/Board';
import { flight, id, instant, now, report, review } from './fixtures';
import { airportBoard, booked, codeshare, completed, shared, taipei, overnightDelay } from './flightCases';
import { scenarios } from './scenarios';

type Row = ComponentProps<typeof FlightRow>;
type Rows = Row & { rows?: Pick<Row, 'flight' | 'reports'>[] };

const meta = {
  title: 'Components/Flights/Flight row',
  component: FlightRow,
  parameters: { panel: 'inset' },
  args: { flight: booked, now, open: fn(), current: false },
  decorators: [
    (Story) => (
      <div className="panel tf-timeline tf-review-list">
        <Story />
      </div>
    ),
  ],
  render: ({ rows, ...props }: Rows) => rows
    ? <>{rows.map((row, index) => <FlightRow key={index} {...props} {...row} />)}</>
    : <FlightRow {...props} />,
} satisfies Meta<Rows>;
export default meta;
type Story = StoryObj<typeof meta>;

const examples = {
  Timetable: {},
  PublicDelay: { args: { flight: shared, open: undefined } },
  SearchMatch: { args: { flight: taipei, reports: [airportBoard] } },
  SearchWithoutUpdates: { args: { flight: taipei } },
  PhoneMatch: {
    args: { flight: codeshare, reports: [report({ status: 'scheduled', gate: '8' })] },
    globals: { viewport: { value: 'phone', isRotated: false } },
  },
  CurrentLeg: { args: { reports: [overnightDelay], current: true } },
  SavedOutcomes: {
    args: { rows: [completed, ...review].map(flight => ({ flight })) },
  },
  ReportAndDecision: {
    args: { rows: [
      { flight: { ...taipei, outcome: 'skipped' }, reports: [airportBoard] },
      { flight: { ...booked, outcome: 'canceled' }, reports: [report({ status: 'canceled' })] },
    ] },
  },
  DateLineBothWays: {
    args: { rows: [
      { flight: flight({ number: 'OL125', from: 'APW', to: 'PPG', date: '2026-06-16', departure: instant(60), arrival: instant(100) }) },
      { flight: flight({ id: id(2), number: 'OL126', from: 'PPG', to: 'APW', departure: instant(170), arrival: instant(210) }) },
    ] },
  },
  MissingTimes: {
    args: { flight: flight({ number: '', departure: undefined, arrival: undefined }), reports: [report({ status: 'unknown' })] },
    globals: { viewport: { value: 'narrow', isRotated: false } },
  },
} satisfies Record<string, Story>;

export const Playground = { name: 'Flight row', ...scenarios(examples, meta.args) };
