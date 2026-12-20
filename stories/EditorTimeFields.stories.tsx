import { type ComponentProps, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import type { Flight } from '@shared/model';
import { initialTimes, TimeFields } from '@/travel/TimeFields';
import { flight } from './fixtures';
import { diverted, expandTimes, overnight, unlisted } from './editor';
import { EditorFrame } from './EditorFrame';
import { scenarios } from './scenarios';

function EditableTimes(props: ComponentProps<typeof TimeFields>) {
  const [fields, setFields] = useState(props.fields);
  return (
    <EditorFrame>
      <TimeFields flight={props.flight} fields={fields} change={(next) => {
        setFields(next);
        props.change(next);
      }} />
    </EditorFrame>
  );
}

function schedule(flight: Flight) {
  return { flight, fields: initialTimes(flight) };
}

const meta = {
  title: 'Components/Editor/Time fields',
  component: TimeFields,
  parameters: { layout: 'padded' },
  args: { change: fn() },
  render: (args) => <EditableTimes {...args} />,
} satisfies Meta<typeof TimeFields>;
export default meta;
type Story = StoryObj<typeof meta>;

const expanded: Story['play'] = ({ canvas }) => expandTimes(canvas);

const examples = {
  Empty: {
    args: schedule(flight({ from: '', to: '', departure: undefined, arrival: undefined })),
  },
  SameDay: { args: schedule(flight()) },
  NextDayArrival: { args: schedule(overnight), play: expanded },
  RunwayEventsAndDiversion: { args: schedule(diverted), play: expanded },
  ActualTimesOnly: {
    args: schedule(flight({
      departure: undefined, arrival: undefined, outcome: 'flown', date: '2026-06-14',
      actualDeparture: '2026-06-14T19:45:00Z', actualArrival: '2026-06-15T02:50:00Z',
    })),
    play: expanded,
  },
  UnlistedAirportsInUTC: { args: schedule(unlisted), play: expanded },
  ArrivalOnPreviousDay: {
    args: schedule(flight({
      number: 'FJ822', from: 'CXI', to: 'HNL', date: '2026-06-16',
      departure: '2026-06-16T01:30:00Z', arrival: '2026-06-16T04:45:00Z',
    })),
    play: expanded,
  },
  FractionalOffsetAtNewYear: {
    args: schedule(flight({
      number: 'RA205', from: 'KTM', to: 'DEL', date: '2025-12-31', outcome: 'flown',
      departure: '2025-12-31T17:30:00Z', arrival: '2025-12-31T19:00:00Z',
    })),
    play: expanded,
  },
  ImportedRepeatedHour: {
    args: schedule(flight({
      date: '2025-11-02', source: 'byair', outcome: 'flown',
      departure: '2025-11-02T01:30:14-05:00', arrival: '2025-11-02T13:32:16Z',
    })),
  },
  NarrowScreen: {
    globals: { viewport: { value: 'narrow', isRotated: false } },
    args: schedule(diverted),
    play: expanded,
  },
} satisfies Record<string, Story>;

export const Playground = { name: 'Time fields', ...scenarios(examples, meta.args) };
