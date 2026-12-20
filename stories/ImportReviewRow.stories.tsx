import type { ComponentProps } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn, userEvent, within } from 'storybook/test';
import type { Preview } from '@shared/import/review';
import { ReviewRow } from '@/import/ReviewRow';
import '@/import/import.css';
import { id } from './fixtures';
import {
  ambiguous, canceled, csv, dateOnly, diverted, exclusions, missingFields, revised, saved, upcoming,
} from './importData';
import { select } from './ImportWizard';
import { cases, InteractiveRow } from './InteractiveRow';
import { scenarios } from './scenarios';

type Cases = ComponentProps<typeof ReviewRow> & { more?: Preview[] };

const meta = {
  title: 'Components/Import/Review row',
  component: ReviewRow,
  parameters: { layout: 'padded' },
  args: { choose: fn(), edit: fn() },
  render: ({ item, more = [], ...actions }: Cases) => (
    <div className="ti-import ti-list" style={{ maxWidth: 624, marginInline: 'auto' }}>
      {[item, ...more].map((row) => <InteractiveRow key={row.input.id} item={row} {...actions} />)}
    </div>
  ),
} satisfies Meta<Cases>;
export default meta;
type Story = StoryObj<typeof meta>;

const examples = {
  FlightDetails: {
    args: cases(csv(diverted)),
    play: async ({ canvasElement }) => {
      const row = within(canvasElement);
      await userEvent.click(row.getByText('Flight details'));
      await row.findByText('Actual gate arrival');
    },
  },
  DateOnly: {
    args: cases(csv(dateOnly)),
    play: async ({ canvasElement }) => {
      const row = within(canvasElement);
      await userEvent.click(row.getByText('Flight details'));
      await row.findByText('Timing');
    },
  },
  InclusionDecisions: {
    args: cases(csv(dateOnly, canceled, upcoming)),
    play: async ({ canvasElement }) => {
      const page = within(canvasElement.ownerDocument.body);
      await select(page, 'Action for row 2', 'Skip row');
      await select(page, 'Action for row 4', 'Add as upcoming');
    },
  },
  CheckBeforeIncluding: {
    args: cases(csv(
      { ...dateOnly, Ownership: '' },
      { ...dateOnly, Ownership: 'mine', Date: '', 'Gate Departure (Actual)': '2025-01-21 08:30' },
      { ...dateOnly, Ownership: 'mine', Date: '2025-02-22', 'Gate Departure (Scheduled)': '2025-02-22T23:30Z' },
    )),
  },
  NeedsCorrection: {
    args: cases(csv(missingFields, ambiguous, { ...upcoming, Flight: 'AF12345678901234567' })),
  },
  ExcludedAtSource: { args: cases(exclusions) },
  CompareWithLogbook: {
    args: cases(csv(revised), [{ ...saved, outcome: 'review' }]),
    play: async ({ canvasElement }) => {
      const row = within(canvasElement);
      await userEvent.click(row.getByText(/Same flight: saved BA117/));
      await row.findByRole('table');
    },
  },
  UpdatingOnNarrowScreen: {
    args: cases(csv(revised), [saved]),
    globals: { viewport: { value: 'narrow', isRotated: false } },
    play: async ({ canvasElement }) => {
      const page = within(canvasElement.ownerDocument.body);
      await select(page, 'Action for row 2', /^Update BA117/);
      await userEvent.click(page.getByText(/Same flight: saved BA117/));
    },
  },
  ChooseSavedFlight: {
    args: cases(csv(revised), [saved, {
      id: id(708), number: '', from: 'LHR', to: 'JFK', date: saved.date, outcome: 'skipped', source: 'manual',
    }]),
    play: async ({ canvasElement }) => {
      const page = within(canvasElement.ownerDocument.body);
      await userEvent.click(page.getByRole('combobox', { name: 'Action for row 2' }));
      await page.findByRole('option', { name: /^Update LHR to JFK/ });
    },
  },
} satisfies Record<string, Story>;

export const Playground = { name: 'Review row', ...scenarios(examples, meta.args) };
