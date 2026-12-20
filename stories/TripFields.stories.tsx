import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import type { Flight } from '@shared/model';
import type { TripChoice } from '@shared/trips';
import { TripFields, tripPlan } from '@/travel/Trip';
import { onward } from './editor';
import { connection, flight, id } from './fixtures';
import { narrow } from './scenes';
import { scenarios } from './scenarios';

interface Props {
  selected: Flight;
  others: Flight[];
  initial: TripChoice;
  change: (choice: TripChoice) => void;
}

function Preview({ selected, others, initial, change }: Props) {
  const [plan] = useState(() => tripPlan(selected, [selected, ...others]));
  const [choice, setChoice] = useState(initial);
  return (
    <div className="tf-entry" style={{ maxWidth: 540 }}>
      <fieldset className="tf-form-reset">
        <TripFields plan={plan} choice={choice} change={(next) => {
          setChoice(next);
          change(next);
        }} />
      </fieldset>
    </div>
  );
}

const meta = {
  title: 'Components/Editor/Trip fields', component: Preview,
  parameters: { layout: 'padded' },
  args: { selected: flight(), others: [onward], initial: { action: '' }, change: fn() },
} satisfies Meta<typeof Preview>;
export default meta;
type Story = StoryObj<typeof meta>;

const examples = {
  SuggestedConnection: {},
  SingleFlight: { args: { others: [] } },
  CurrentTrip: { args: { selected: connection[0], others: connection.slice(1) } },
  JoinPrivateTrip: {
    args: { others: [{ ...onward, hidden: true, muted: true }], initial: { action: onward.id } },
  },
  TripUnavailable: { args: { initial: { action: id(47) } } },
  SmallPhone: { globals: narrow },
} satisfies Record<string, Story>;

export const Playground = { name: 'Trip fields', ...scenarios(examples, meta.args) };
