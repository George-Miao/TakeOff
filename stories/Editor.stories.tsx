import { type ComponentProps, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fireEvent, fn, userEvent, waitFor } from 'storybook/test';
import type { FlightActions, Search } from '@shared/model';
import { Timeline } from '@/travel/Board';
import { FlightEditor } from '@/travel/Editor';
import { actions, connection, flight, now, review } from './fixtures';
import { pending } from './store';
import { applyEdits, dialog, diverted, expandTimes, onward, overnight, portal, press, unlisted } from './editor';
import { airportInput, byNumber, byRoute, fillSearch, historical, search, searchResults } from './editorSearch';
import { EditorDialog } from './EditorFrame';
import { scenarios } from './scenarios';

function FlightSession(props: ComponentProps<typeof FlightEditor>) {
  const [record, setRecord] = useState(props.flight);
  const [flights, setFlights] = useState(props.flights);
  const save: FlightActions['save'] = async (changes, remove) => {
    await props.save(changes, remove);
    setFlights(applyEdits(flights, changes, remove));
    // Add and edit return the current flight first. Deletion returns no record.
    setRecord(changes[0]);
  };
  const visible = record ? [record] : flights;
  return (
    <EditorDialog
      label={record ? 'Edit flight' : 'Add flight'}
      close={props.close}
      summary={visible.length > 0 && <Timeline trips={[visible]} now={now} />}
    >
      {(close) => <FlightEditor {...props} flight={record} flights={flights} save={save} close={close} />}
    </EditorDialog>
  );
}

const meta = {
  title: 'Components/Editor/Flight editor',
  component: FlightEditor,
  parameters: {
    layout: 'padded',
    ...searchResults('FlightAware'),
  },
  args: {
    ...actions({ flights: [] }), searchEnabled: true, close: fn(),
    checks: { defaultFrequency: 'mid', provider: 'FlightAware', alerts: false },
  },
  render: (args) => <FlightSession {...args} />,
} satisfies Meta<typeof FlightEditor>;
export default meta;
type Story = StoryObj<typeof meta>;

async function manual(canvasElement: HTMLElement, query?: Search) {
  const form = await dialog(canvasElement);
  if (query) await fillSearch(form, query);
  await press(form, 'Manual');
  await form.findByText('Manual entry');
  return form;
}

async function choose(canvasElement: HTMLElement, query: Search = byNumber, number = /BA178/) {
  const form = await dialog(canvasElement);
  await search(form, query);
  await press(form, number);
  await form.findByText('Review flight');
  return form;
}

function invalidTime(label: string, value: string, advanced = false): Story['play'] {
  return async ({ canvasElement }) => {
    const form = await dialog(canvasElement);
    if (advanced) await expandTimes(form);
    await fireEvent.change(form.getByLabelText(label), { target: { value } });
    await press(form, 'Save changes');
    const error = await form.findByRole('alert');
    error.scrollIntoView({ block: 'center' });
  };
}

const failedSave = fn<FlightActions['save']>(async () => { throw new Error('Flight storage is not ready.'); });

async function deleting(canvasElement: HTMLElement) {
  const form = await dialog(canvasElement);
  await press(form, 'Delete flight');
  const question = await form.findByRole('alert');
  question.scrollIntoView({ block: 'center' });
  return form;
}

const examples = {
  AddFlight: {},
  SearchAllowance: {
    play: async ({ canvasElement }) => {
      const form = await dialog(canvasElement);
      await userEvent.hover(form.getByRole('button', { name: 'Search allowance' }));
      await portal(canvasElement).findByRole('tooltip');
    },
  },
  NoProvider: {
    args: { searchEnabled: false, checks: { defaultFrequency: 'mid', provider: 'None', alerts: false } },
    async play({ canvasElement }) {
      const form = await dialog(canvasElement);
      await expect(await form.findByText('Manual entry')).toBeVisible();
      await expect(form.getByRole('button', { name: 'Search flights' })).toBeDisabled();
      await expect(form.queryByRole('radiogroup', { name: 'Status check frequency' })).toBeNull();
      await expect(form.getByRole('button', { name: 'Add flight' })).toBeEnabled();
    },
  },
  OfflineManualEntry: { args: { online: false } },
  ManualEntry: {
    play: async ({ canvasElement }) => { await manual(canvasElement); },
  },
  ManualFromNumber: {
    play: async ({ canvasElement }) => { await manual(canvasElement, byNumber); },
  },
  PastManualFlight: {
    play: async ({ canvasElement }) => {
      const form = await manual(canvasElement, { ...byRoute, date: historical.date });
      await form.findByRole('button', { name: 'Add as arrived' });
    },
  },
  ReviewByNumber: {
    play: async ({ canvasElement }) => { await choose(canvasElement); },
  },
  ReviewByRoute: {
    parameters: searchResults('AeroDataBox'),
    play: async ({ canvasElement }) => { await choose(canvasElement, byRoute, /BA112/); },
  },
  PastResultNeedsReview: {
    play: async ({ canvasElement }) => {
      const form = await choose(canvasElement, historical);
      const record = await form.findByRole('combobox', { name: 'Your flight record' });
      await expect(record).toHaveTextContent('Review');
    },
  },
  ReturnToResults: {
    play: async ({ canvasElement }) => {
      const form = await choose(canvasElement, byRoute);
      await press(form, 'Back to search');
      await form.findByRole('button', { name: /BA178/ });
    },
  },
  PossibleDuplicate: {
    args: { flights: connection },
    play: async ({ canvasElement }) => {
      const form = await choose(canvasElement);
      const warning = await form.findByText(/A flight with this number/);
      warning.scrollIntoView({ block: 'center' });
    },
  },
  TripSettings: {
    args: { flights: [onward] },
    play: async ({ canvasElement }) => {
      await press(await choose(canvasElement), 'Trip settings');
      const trip = await dialog(canvasElement, 'Trip settings');
      await trip.findByRole('button', { name: 'Join trip' });
    },
  },
  AppliedTripSettings: {
    args: { flights: [onward] },
    play: async ({ canvasElement }) => {
      const form = await choose(canvasElement);
      await press(form, 'Trip settings');
      const trip = await dialog(canvasElement, 'Trip settings');
      await press(trip, 'Join trip');
      const hide = trip.getByRole('checkbox', { name: /Hide trip/ });
      await userEvent.click(hide);
      await press(trip, 'Apply');
      await waitFor(() => expect(hide).not.toBeInTheDocument());
      await press(form, 'Trip settings');
      const applied = await dialog(canvasElement, 'Trip settings');
      await expect(applied.getByRole('checkbox', { name: /Hide trip/ })).toBeChecked();
    },
  },
  ConfirmedFlight: {
    play: async ({ canvasElement, canvas }) => {
      await press(await choose(canvasElement), 'Confirm flight');
      await canvas.findByRole('button', { name: 'Edit flight' });
      await canvas.findByText('BA178');
    },
  },
  EditFlight: { args: { flight: connection[0] } },
  StatusChecks: {
    args: { flight: { ...connection[0], checkFrequency: 'high' }, flights: connection },
    async play({ canvasElement }) {
      const form = await dialog(canvasElement);
      form.getByRole('radiogroup', { name: 'Status check frequency' }).scrollIntoView({ block: 'center' });
    },
  },
  Overnight: { args: { flight: overnight } },
  HistoricalAirports: { args: { flight: unlisted } },
  ImportedRunwayEvents: {
    args: { flight: diverted },
    play: async ({ canvasElement }) => expandTimes(await dialog(canvasElement)),
  },
  AllFlightDetails: {
    args: { flight: diverted },
    play: async ({ canvasElement }) => {
      const form = await dialog(canvasElement);
      form.getByRole('textbox', { name: 'Notes' }).scrollIntoView({ block: 'center' });
    },
  },
  OutcomeOptions: {
    args: { flight: review[0] },
    play: async ({ canvasElement }) => {
      const form = await dialog(canvasElement);
      await userEvent.click(form.getByRole('combobox', { name: /Your flight record/ }));
      await portal(canvasElement).findByRole('listbox', { name: 'Your flight record' });
    },
  },
  MarkedAsArrived: {
    args: { flight: review[0] },
    play: async ({ canvasElement, canvas }) => {
      const form = await dialog(canvasElement);
      await userEvent.click(form.getByRole('combobox', { name: /Your flight record/ }));
      const option = await portal(canvasElement).findByRole('option', { name: 'Arrived' });
      await userEvent.click(option);
      await waitFor(() => expect(option).not.toBeVisible());
      await press(form, 'Save changes');
      await canvas.findByRole('button', { name: 'Edit flight' });
      await canvas.findByText('Arrived');
    },
  },
  Canceled: { args: { flight: review[1] } },
  SkippedWithoutTimes: { args: { flight: review[2] } },
  InvalidAirport: {
    play: async ({ canvasElement }) => {
      const form = await manual(canvasElement);
      const origin = form.getByRole('combobox', { name: 'From' });
      await airportInput(form, 'From', 'XX');
      await airportInput(form, 'To', 'LHR');
      await press(form, 'Add flight');
      await expect(origin).toBeInvalid();
    },
  },
  MissingArrivalDate: {
    args: { flight: overnight },
    play: invalidTime('Arrival time date', ''),
  },
  ArrivalBeforeDeparture: {
    args: { flight: flight() },
    play: invalidTime('Arrival time', '12:00'),
  },
  ActualArrivalBeforeDeparture: {
    args: { flight: diverted },
    play: invalidTime('Actual arrival', '00:01', true),
  },
  ScheduledLandingBeforeTakeoff: {
    args: { flight: diverted },
    play: invalidTime('Scheduled landing', '00:01', true),
  },
  LandingBeforeTakeoff: {
    args: { flight: diverted },
    play: invalidTime('Landing', '00:01', true),
  },
  SpringForwardGap: {
    args: { flight: flight({ date: '2026-03-08', outcome: 'flown', departure: undefined, arrival: undefined }) },
    play: invalidTime('Departure time', '02:30'),
  },
  RepeatedLocalHour: {
    args: { flight: flight({ date: '2025-11-02', outcome: 'flown', departure: undefined, arrival: undefined }) },
    play: invalidTime('Departure time', '01:30'),
  },
  Saving: {
    args: { flight: connection[0], save: fn(pending) },
    play: async ({ canvasElement }) => {
      const form = await dialog(canvasElement);
      await press(form, 'Save changes');
      await form.findByRole('button', { name: /Saving/ });
    },
  },
  SaveFailed: {
    args: { save: failedSave },
    play: async ({ canvasElement }) => {
      const form = await choose(canvasElement);
      await press(form, 'Confirm flight');
      const error = await form.findByRole('alert');
      error.scrollIntoView({ block: 'center' });
    },
  },
  ConfirmDeletion: {
    args: { flight: connection[0] },
    play: async ({ canvasElement }) => { await deleting(canvasElement); },
  },
  Deleting: {
    args: { flight: connection[0], save: fn(pending) },
    play: async ({ canvasElement }) => {
      const form = await deleting(canvasElement);
      await press(form, 'Confirm deletion');
      await form.findByRole('button', { name: /Deleting/ });
    },
  },
  DeletionFailed: {
    args: { flight: unlisted, save: failedSave },
    play: async ({ canvasElement }) => {
      const form = await deleting(canvasElement);
      await press(form, 'Confirm deletion');
      const error = await form.findByText('Flight storage is not ready.');
      error.scrollIntoView({ block: 'center' });
    },
  },
  DeletedOneLeg: {
    args: { flight: connection[0], flights: connection },
    play: async ({ canvasElement, canvas }) => {
      await press(await deleting(canvasElement), 'Confirm deletion');
      await canvas.findByRole('button', { name: 'Add flight' });
      await canvas.findByText(connection[1].number);
    },
  },
  PhoneRouteResults: {
    globals: { viewport: { value: 'phone', isRotated: false } },
    play: async ({ canvasElement }) => {
      const form = await dialog(canvasElement);
      await search(form, byRoute);
      await form.findByRole('heading', { name: 'Choose your flight' });
    },
  },
  PhoneManualEntry: {
    globals: { viewport: { value: 'phone', isRotated: false } },
    play: async ({ canvasElement }) => { await manual(canvasElement, byRoute); },
  },
  NarrowDeleteConfirmation: {
    globals: { viewport: { value: 'narrow', isRotated: false } },
    args: { flight: unlisted },
    play: async ({ canvasElement }) => { await deleting(canvasElement); },
  },
} satisfies Record<string, Story>;

export const Playground = { name: 'Flight editor', ...scenarios(examples, meta.args) };
