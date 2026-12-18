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
      summary={visible.length > 0 && <div className="panel"><Timeline legs={visible} now={now} /></div>}
    >
      {(close) => <FlightEditor {...props} flight={record} flights={flights} save={save} close={close} />}
    </EditorDialog>
  );
}

const meta = {
  title: 'Forms/Flight editor',
  component: FlightEditor,
  parameters: {
    layout: 'padded',
    controls: { include: ['online', 'searchEnabled'] },
    ...searchResults('FlightAware'),
  },
  args: { ...actions({ flights: [] }), searchEnabled: true, close: fn() },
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

export const AddFlight: Story = {};
export const SearchAllowance: Story = {
  play: async ({ canvasElement }) => {
    const form = await dialog(canvasElement);
    await userEvent.hover(form.getByRole('button', { name: 'Search allowance' }));
    await portal(canvasElement).findByRole('tooltip');
  },
};
export const NoServerKey: Story = { args: { searchEnabled: false } };
export const OfflineManualEntry: Story = { args: { online: false } };
export const OfflineSearch: Story = {
  args: { online: false },
  play: async ({ canvasElement }) => press(await dialog(canvasElement), 'Back to search'),
};
export const ManualEntry: Story = {
  play: async ({ canvasElement }) => { await manual(canvasElement); },
};
export const ManualFromNumber: Story = {
  play: async ({ canvasElement }) => { await manual(canvasElement, byNumber); },
};
export const PastManualFlight: Story = {
  play: async ({ canvasElement }) => {
    const form = await manual(canvasElement, { ...byRoute, date: historical.date });
    await form.findByRole('button', { name: 'Add as arrived' });
  },
};
export const ReviewByNumber: Story = {
  play: async ({ canvasElement }) => { await choose(canvasElement); },
};
export const ReviewByRoute: Story = {
  parameters: searchResults('AeroDataBox'),
  play: async ({ canvasElement }) => { await choose(canvasElement, byRoute, /BA112/); },
};
export const PastResultNeedsReview: Story = {
  play: async ({ canvasElement }) => {
    const form = await choose(canvasElement, historical);
    const record = await form.findByRole('combobox', { name: 'Your flight record' });
    await expect(record).toHaveTextContent('Review');
  },
};
export const ReturnToResults: Story = {
  play: async ({ canvasElement }) => {
    const form = await choose(canvasElement, byRoute);
    await press(form, 'Back to search');
    await form.findByRole('button', { name: /BA178/ });
  },
};
export const PossibleDuplicate: Story = {
  args: { flights: connection },
  play: async ({ canvasElement }) => {
    const form = await choose(canvasElement);
    const warning = await form.findByText(/A flight with this number/);
    warning.scrollIntoView({ block: 'center' });
  },
};
export const TripSettings: Story = {
  args: { flights: [onward] },
  play: async ({ canvasElement }) => {
    await press(await choose(canvasElement), 'Trip settings');
    const trip = await dialog(canvasElement, 'Trip settings');
    await trip.findByRole('button', { name: 'Join trip' });
  },
};
export const AppliedTripSettings: Story = {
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
};
export const ConfirmedFlight: Story = {
  play: async ({ canvasElement, canvas }) => {
    await press(await choose(canvasElement), 'Confirm flight');
    await canvas.findByRole('button', { name: 'Edit flight' });
    await canvas.findByText('BA178');
  },
};

export const EditFlight: Story = { args: { flight: connection[0] } };
export const Overnight: Story = { args: { flight: overnight } };
export const HistoricalAirports: Story = { args: { flight: unlisted } };
export const ImportedRunwayEvents: Story = {
  args: { flight: diverted },
  play: async ({ canvasElement }) => expandTimes(await dialog(canvasElement)),
};
export const AllFlightDetails: Story = {
  args: { flight: diverted },
  play: async ({ canvasElement }) => {
    const form = await dialog(canvasElement);
    form.getByRole('textbox', { name: 'Notes' }).scrollIntoView({ block: 'center' });
  },
};
export const OutcomeOptions: Story = {
  args: { flight: review[0] },
  play: async ({ canvasElement }) => {
    const form = await dialog(canvasElement);
    await userEvent.click(form.getByRole('combobox', { name: /Your flight record/ }));
    await portal(canvasElement).findByRole('listbox', { name: 'Your flight record' });
  },
};
export const MarkedAsArrived: Story = {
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
};
export const Canceled: Story = { args: { flight: review[1] } };
export const SkippedWithoutTimes: Story = { args: { flight: review[2] } };

export const InvalidAirport: Story = {
  play: async ({ canvasElement }) => {
    const form = await manual(canvasElement);
    const origin = form.getByRole('combobox', { name: 'From' });
    await airportInput(form, 'From', 'XX');
    await airportInput(form, 'To', 'LHR');
    await press(form, 'Add flight');
    await expect(origin).toBeInvalid();
  },
};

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

export const MissingArrivalDate: Story = {
  args: { flight: overnight },
  play: invalidTime('Arrival time date', ''),
};
export const ArrivalBeforeDeparture: Story = {
  args: { flight: flight() },
  play: invalidTime('Arrival time', '12:00'),
};
export const ActualArrivalBeforeDeparture: Story = {
  args: { flight: diverted },
  play: invalidTime('Actual arrival', '00:01', true),
};
export const ScheduledLandingBeforeTakeoff: Story = {
  args: { flight: diverted },
  play: invalidTime('Scheduled landing', '00:01', true),
};
export const LandingBeforeTakeoff: Story = {
  args: { flight: diverted },
  play: invalidTime('Landing', '00:01', true),
};
export const SpringForwardGap: Story = {
  args: { flight: flight({ date: '2026-03-08', outcome: 'flown', departure: undefined, arrival: undefined }) },
  play: invalidTime('Departure time', '02:30'),
};
export const RepeatedLocalHour: Story = {
  args: { flight: flight({ date: '2025-11-02', outcome: 'flown', departure: undefined, arrival: undefined }) },
  play: invalidTime('Departure time', '01:30'),
};

const failedSave = fn<FlightActions['save']>(async () => { throw new Error('Flight storage is not ready.'); });
export const Saving: Story = {
  args: { flight: connection[0], save: fn(pending) },
  play: async ({ canvasElement }) => {
    const form = await dialog(canvasElement);
    await press(form, 'Save changes');
    await form.findByRole('button', { name: /Saving/ });
  },
};
export const SaveFailed: Story = {
  args: { save: failedSave },
  play: async ({ canvasElement }) => {
    const form = await choose(canvasElement);
    await press(form, 'Confirm flight');
    const error = await form.findByRole('alert');
    error.scrollIntoView({ block: 'center' });
  },
};

async function deleting(canvasElement: HTMLElement) {
  const form = await dialog(canvasElement);
  await press(form, 'Delete flight');
  const question = await form.findByRole('alert');
  question.scrollIntoView({ block: 'center' });
  return form;
}

export const ConfirmDeletion: Story = {
  args: { flight: connection[0] },
  play: async ({ canvasElement }) => { await deleting(canvasElement); },
};
export const Deleting: Story = {
  args: { flight: connection[0], save: fn(pending) },
  play: async ({ canvasElement }) => {
    const form = await deleting(canvasElement);
    await press(form, 'Confirm deletion');
    await form.findByRole('button', { name: /Deleting/ });
  },
};
export const DeletionFailed: Story = {
  args: { flight: unlisted, save: failedSave },
  play: async ({ canvasElement }) => {
    const form = await deleting(canvasElement);
    await press(form, 'Confirm deletion');
    const error = await form.findByText('Flight storage is not ready.');
    error.scrollIntoView({ block: 'center' });
  },
};

export const DeletedOneLeg: Story = {
  args: { flight: connection[0], flights: connection },
  play: async ({ canvasElement, canvas }) => {
    await press(await deleting(canvasElement), 'Confirm deletion');
    await canvas.findByRole('button', { name: 'Add flight' });
    await canvas.findByText(connection[1].number);
  },
};

export const PhoneRouteResults: Story = {
  globals: { viewport: { value: 'phone', isRotated: false } },
  play: async ({ canvasElement }) => {
    const form = await dialog(canvasElement);
    await search(form, byRoute);
    await form.findByRole('heading', { name: 'Choose your flight' });
  },
};
export const PhoneManualEntry: Story = {
  globals: { viewport: { value: 'phone', isRotated: false } },
  play: async ({ canvasElement }) => { await manual(canvasElement, byRoute); },
};
export const NarrowDeleteConfirmation: Story = {
  globals: { viewport: { value: 'narrow', isRotated: false } },
  args: { flight: unlisted },
  play: async ({ canvasElement }) => { await deleting(canvasElement); },
};
