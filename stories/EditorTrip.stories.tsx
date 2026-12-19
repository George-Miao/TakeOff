import { type ComponentProps, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { tripUpdates, type TripChoice } from '@shared/trips';
import { Timeline } from '@/travel/Board';
import { TripEditor, tripPlan } from '@/travel/Trip';
import { connection, flight, id, instant, now, onward as laterFlights } from './fixtures';
import { pending } from './store';
import { applyEdits, dialog, onward, portal, press, unlisted } from './editor';
import { EditorDialog } from './EditorFrame';
import { scenarios } from './scenarios';

type TripProps = ComponentProps<typeof TripEditor>;

function TripSession(props: TripProps) {
  const [plan, setPlan] = useState(props.plan);
  const [initial, setInitial] = useState(props.initial);
  async function apply(choice: TripChoice) {
    if (initial) {
      await props.save(choice);
      setInitial(choice);
      return;
    }
    // An existing trip saves real leg updates, whereas an add-flight draft just retains the choice.
    const current = plan.mine.find((leg) => leg.id === plan.id)!;
    const changes = tripUpdates(current, plan, choice);
    await props.save(choice);
    const flights = applyEdits([...plan.mine, ...plan.others.flat()], changes);
    setPlan(tripPlan(flights.find((leg) => leg.id === plan.id)!, flights));
  }
  return (
    <EditorDialog
      label={initial ? 'Trip settings' : 'Edit trip'}
      close={props.close}
      summary={!initial && <div className="panel"><Timeline legs={plan.mine} now={now} /></div>}
    >
      {(close) => <TripEditor plan={plan} initial={initial} save={apply} close={close} />}
    </EditorDialog>
  );
}

const meta = {
  title: 'Components/Editor/Trip editor',
  component: TripEditor,
  parameters: { layout: 'padded' },
  args: { save: fn<TripProps['save']>(), close: fn() },
  render: (args) => <TripSession {...args} />,
} satisfies Meta<typeof TripEditor>;
export default meta;
type Story = StoryObj<typeof meta>;

const selected = flight();

const feeder = flight({
  id: id(47), number: 'B6117', from: 'BOS', to: 'JFK', departure: instant(-85), arrival: instant(-5),
});

const privateConnection = tripPlan(selected, [selected, { ...feeder, hidden: true, muted: true }]);

const pair = tripPlan(connection[0], connection);

const multiCity = tripPlan(connection[0], [
  { ...feeder, tripId: connection[0].tripId },
  ...connection,
  ...laterFlights.slice(0, 2).map((leg) => ({ ...leg, tripId: id(48) })),
  unlisted,
]);

async function groupMenu(canvasElement: HTMLElement) {
  const form = await dialog(canvasElement, 'Edit trip');
  const trigger = form.getByRole('combobox', { name: /Group flights/ });
  trigger.scrollIntoView({ block: 'center' });
  await userEvent.click(trigger);
  return portal(canvasElement).findByRole('listbox', { name: 'Group flights' });
}

function selectGroup(name: RegExp): Story['play'] {
  return async ({ canvasElement }) => {
    const menu = await groupMenu(canvasElement);
    await userEvent.click(await within(menu).findByRole('option', { name }));
    await waitFor(() => expect(menu).not.toBeVisible());
  };
}

const examples = {
  SingleFlight: { args: { plan: tripPlan(selected, [selected]) } },
  NewFlight: {
    args: { plan: tripPlan(flight({ from: '', to: '' }), []), initial: { action: '' } },
  },
  CurrentTrip: { args: { plan: pair } },
  BetweenTwoTrips: {
    args: { plan: tripPlan(selected, [feeder, onward]), initial: { action: '' } },
  },
  DivertedConnection: {
    args: {
      plan: tripPlan(selected, [selected, {
        ...feeder, to: 'EWR', divertedTo: 'JFK', outcome: 'flown', departure: undefined, arrival: undefined,
        actualDeparture: feeder.departure, actualArrival: feeder.arrival,
      }]),
    },
  },
  FullDayLayover: {
    args: { plan: tripPlan(selected, [selected, { ...onward, departure: instant(1980), arrival: instant(2060) }]) },
  },
  NoSuggestedConnection: {
    args: {
      plan: tripPlan(selected, [
        selected, { ...feeder, outcome: 'canceled' }, { ...onward, departure: instant(1981), arrival: instant(2061) },
      ]),
    },
  },
  SplitAndMergeOptions: {
    args: { plan: multiCity },
    play: async ({ canvasElement }) => { await groupMenu(canvasElement); },
  },
  SplitTwoLegTrip: {
    args: { plan: pair },
    play: selectGroup(/^Split before LHR to CDG/),
  },
  SplitBeforeSelectedFlight: {
    args: { plan: multiCity },
    play: selectGroup(/^Split before JFK to LHR/),
  },
  SeparateMiddleFlight: {
    args: { plan: multiCity },
    play: selectGroup(/^Separate this flight only/),
  },
  MergeTwoTrips: {
    args: { plan: multiCity },
    play: selectGroup(/^CDG to OKA/),
  },
  JoinHiddenAndMutedTrip: {
    args: { plan: privateConnection },
    play: async ({ canvasElement }) => {
      const form = await dialog(canvasElement, 'Edit trip');
      await press(form, 'Join trip');
      await expect(form.getByRole('checkbox', { name: /Hide trip/ })).toBeChecked();
      await expect(form.getByRole('checkbox', { name: /Mute trip/ })).toBeChecked();
    },
  },
  HideWithAlerts: {
    args: { plan: pair },
    play: async ({ canvasElement }) => {
      const form = await dialog(canvasElement, 'Edit trip');
      await userEvent.click(form.getByRole('checkbox', { name: /Hide trip/ }));
    },
  },
  ShareWithoutAlerts: {
    args: { plan: privateConnection },
    play: async ({ canvasElement }) => {
      const form = await dialog(canvasElement, 'Edit trip');
      await press(form, 'Join trip');
      await userEvent.click(form.getByRole('checkbox', { name: /Hide trip/ }));
    },
  },
  TripNoLongerAvailable: {
    args: { plan: tripPlan(selected, [onward]), initial: { action: feeder.id } },
  },
  Saving: {
    args: { plan: pair, save: fn<TripProps['save']>(pending) },
    play: async ({ canvasElement }) => {
      const form = await dialog(canvasElement, 'Edit trip');
      await press(form, 'Save trip');
      await form.findByRole('button', { name: /Saving/ });
    },
  },
  SaveFailed: {
    args: {
      plan: privateConnection,
      save: fn<TripProps['save']>(async () => { throw new Error('Flight storage is not ready.'); }),
    },
    play: async ({ canvasElement }) => {
      const form = await dialog(canvasElement, 'Edit trip');
      await press(form, 'Join trip');
      await press(form, 'Save trip');
      await form.findByRole('alert');
    },
  },
  SavedConnection: {
    args: { plan: privateConnection },
    play: async ({ canvasElement, canvas }) => {
      const form = await dialog(canvasElement, 'Edit trip');
      await press(form, 'Join trip');
      await press(form, 'Save trip');
      await canvas.findByRole('button', { name: 'Edit trip' });
      await canvas.findByText('B6117');
    },
  },
  PhoneConnections: {
    globals: { viewport: { value: 'phone', isRotated: false } },
    args: { plan: tripPlan(selected, [feeder, selected, onward]) },
  },
} satisfies Record<string, Story>;

export const Playground = { name: 'Trip editor', ...scenarios(examples) };
