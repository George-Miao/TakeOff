import { type ComponentProps, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import type { Flight } from '@shared/model';
import { initialTimes, TimeFields } from '@/travel/TimeFields';
import { flight } from './fixtures';
import { diverted, expandTimes, overnight, unlisted } from './editor';
import { EditorFrame } from './EditorFrame';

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
  title: 'Forms/Time fields',
  component: TimeFields,
  parameters: { layout: 'padded', controls: { disable: true } },
  args: { change: fn() },
  render: (args) => <EditableTimes {...args} />,
} satisfies Meta<typeof TimeFields>;
export default meta;
type Story = StoryObj<typeof meta>;
const expanded: Story['play'] = ({ canvas }) => expandTimes(canvas);

export const Empty: Story = {
  args: schedule(flight({ from: '', to: '', departure: undefined, arrival: undefined })),
};
export const SameDay: Story = { args: schedule(flight()) };
export const NextDayArrival: Story = { args: schedule(overnight), play: expanded };
export const RunwayEventsAndDiversion: Story = { args: schedule(diverted), play: expanded };
export const ActualTimesOnly: Story = {
  args: schedule(flight({
    departure: undefined, arrival: undefined, outcome: 'flown', date: '2026-06-14',
    actualDeparture: '2026-06-14T19:45:00Z', actualArrival: '2026-06-15T02:50:00Z',
  })),
  play: expanded,
};
export const UnlistedAirportsInUTC: Story = { args: schedule(unlisted), play: expanded };
export const ArrivalOnPreviousDay: Story = {
  args: schedule(flight({
    number: 'FJ822', from: 'CXI', to: 'HNL', date: '2026-06-16',
    departure: '2026-06-16T01:30:00Z', arrival: '2026-06-16T04:45:00Z',
  })),
  play: expanded,
};
export const FractionalOffsetAtNewYear: Story = {
  args: schedule(flight({
    number: 'RA205', from: 'KTM', to: 'DEL', date: '2025-12-31', outcome: 'flown',
    departure: '2025-12-31T17:30:00Z', arrival: '2025-12-31T19:00:00Z',
  })),
  play: expanded,
};
export const ImportedRepeatedHour: Story = {
  args: schedule(flight({
    date: '2025-11-02', source: 'byair', outcome: 'flown',
    departure: '2025-11-02T01:30:14-05:00', arrival: '2025-11-02T13:32:16Z',
  })),
};
export const NarrowScreen: Story = {
  globals: { viewport: { value: 'narrow', isRotated: false } },
  args: schedule(diverted),
  play: expanded,
};
