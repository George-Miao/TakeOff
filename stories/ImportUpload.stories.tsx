import { createRef } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fireEvent, fn, userEvent, waitFor, within } from 'storybook/test';
import type { Flight, FlightActions } from '@shared/model';
import { ImportFlights } from '@/import/ImportFlights';
import { id } from './fixtures';
import {
  ambiguous, byAir, byAirLegacy, canceled, codeshares, competingUpdates, csv, dateOnly, exclusions,
  flighty, invalidDate, repeats, revised, saved, upcoming,
} from './importData';
import { ImportSession, click, confirm, file, preview, select, type Page, upload } from './ImportWizard';
import { scenarios } from './scenarios';

const meta = {
  title: 'Components/Import/Upload',
  component: ImportFlights,
  parameters: { layout: 'padded' },
  args: { flights: [], save: fn<FlightActions['save']>(async () => { }), close: fn() },
  render: (props) => <ImportSession {...props} />,
} satisfies Meta<typeof ImportFlights>;
export default meta;
type Story = StoryObj<typeof meta>;

function rejected(text: string, reason: RegExp): Story['play'] {
  return async ({ canvasElement }) => {
    const page = await upload(canvasElement, file(text));
    await expect(await page.findByRole('alert')).toHaveTextContent(reason);
  };
}

async function mixedBatch(canvas: HTMLElement) {
  const page = await preview(canvas, csv(revised, dateOnly, canceled, upcoming, invalidDate));
  await select(page, 'Action for row 2', /^Update BA117/);
  await select(page, 'Action for row 5', 'Add as upcoming');
  await confirm(page);
  return page;
}

async function saveHistory(page: Page) {
  await userEvent.click(page.getByRole('checkbox', { name: /I flew/ }));
  await click(page, /^Save \d+ flights?$/);
}

async function returnToLogbook(page: Page, dismiss: (page: Page) => Promise<void>) {
  const dialog = page.getByRole('dialog');
  await dismiss(page);
  // DialogPresence retains the old wizard until the exit transition completes.
  await waitFor(() => expect(dialog).not.toBeInTheDocument());
  await page.findByRole('region', { name: 'Logbook entries' });
}

const sync = createRef<(flights: Flight[]) => void>();

const examples = {
  ChooseFile: {},
  Dragging: {
    play: async ({ canvasElement }) => {
      const page = within(canvasElement.ownerDocument.body);
      await fireEvent.dragOver(await page.findByLabelText('Choose a CSV file'));
    },
  },
  MultipleFiles: {
    play: async ({ canvasElement }) => {
      const page = within(canvasElement.ownerDocument.body);
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(file(flighty));
      dataTransfer.items.add(file(byAir, 'byAir.csv'));
      await fireEvent.drop(await page.findByLabelText('Choose a CSV file'), { dataTransfer });
      await page.findByText('Choose one CSV export at a time.');
    },
  },
  ReadingFile: {
    play: async ({ canvasElement }) => {
      // Hold just this file's read open. The dialog remains dismissible and timers keep running.
      class PendingFile extends File {
        override text() {
          return new Promise<string>(() => {});
        }
      }
      const page = await upload(canvasElement, new PendingFile([flighty], 'Flighty.csv', { type: 'text/csv' }));
      await page.findByText('Reading CSV…');
    },
  },
  EmptyFile: { play: rejected('', /CSV is empty/) },
  HeaderOnly: { play: rejected('Date,Airline,Flight,From,To\n', /no flight rows/) },
  BinaryFile: { play: rejected('PK\0\0', /UTF-8 CSV/) },
  UnsupportedExport: {
    play: rejected('Day,Carrier,Route\n2024-06-01,BA,LHR-JFK', /Header not recognized/),
  },
  DuplicateColumn: {
    play: rejected('Date,Airline,Flight,From,To,Seat,Seat', /appears twice/),
  },
  MalformedHeader: {
    play: rejected('Date,Airline,Flight,From,To,"Notes\n2024-06-01,BA,117,LHR,JFK,', /Check the CSV header/),
  },
  Flighty: {
    play: async ({ canvasElement }) => {
      await preview(canvasElement, flighty);
    },
  },
  ByAir: {
    name: 'byAir - dates at each airport',
    play: async ({ canvasElement }) => {
      const page = await preview(canvasElement, byAir, 'byAir.csv');
      const first = within(page.getByRole('article', { name: 'CSV row 2' }));
      await userEvent.click(first.getByText('Flight details'));
      await first.findByText('Actual gate arrival');
    },
  },
  ClockOnly: {
    name: 'byAir - clock-only export',
    play: async ({ canvasElement }) => {
      await preview(canvasElement, byAirLegacy, 'byAir-history.csv');
    },
  },
  LargeExport: {
    play: async ({ canvasElement }) => {
      // More than 50 rows exercises the asynchronous checking pass before preview.
      const rows = Array.from({ length: 52 }, (_, i) => ({
        Date: new Date(Date.UTC(2025, 0, 3 + i * 7)).toISOString().slice(0, 10),
        Airline: 'KL', Flight: i % 2 ? '982' : '981', From: i % 2 ? 'LCY' : 'AMS', To: i % 2 ? 'AMS' : 'LCY',
      }));
      const page = await preview(canvasElement, csv(...rows), 'Weekly commutes - Flighty 2025.csv');
      await page.findByText(/Flighty · 52 rows/);
    },
  },
  FileChanged: {
    play: async ({ canvasElement }) => {
      await click(await preview(canvasElement, byAir, 'byAir.csv'), 'Change file');
      const page = await preview(canvasElement, csv(upcoming), 'Next trip.csv');
      await page.findByText(/Flighty · 1 row$/);
    },
  },
  NothingImportable: {
    play: async ({ canvasElement }) => {
      await preview(canvasElement, exclusions, 'Damaged export.csv');
    },
  },
  AlreadySavedAndRepeated: {
    args: { flights: [saved] },
    play: async ({ canvasElement }) => {
      await preview(canvasElement, repeats);
    },
  },
  NeedsReview: {
    play: async ({ canvasElement }) => {
      const page = await preview(canvasElement, byAir, 'byAir.csv');
      await click(page, 'Review');
      await page.findByText(/Needs review \(2\)/);
    },
  },
  SearchByDiversion: {
    play: async ({ canvasElement }) => {
      const page = await preview(canvasElement, flighty);
      await select(page, 'Filter rows', /^Included/);
      await userEvent.type(page.getByRole('searchbox'), 'ord');
      await page.findByText((_, node) => node?.textContent === 'Diverted to ORD', { selector: 'small' });
    },
  },
  SkippedOnPhone: {
    globals: { viewport: { value: 'phone', isRotated: false } },
    play: async ({ canvasElement }) => {
      const page = await preview(canvasElement, flighty, 'Flighty - all trips from 2024 to 2026.csv');
      await select(page, 'Filter rows', /^Skipped/);
    },
  },
  NoSearchResults: {
    play: async ({ canvasElement }) => {
      const page = await preview(canvasElement, flighty);
      await userEvent.type(page.getByRole('searchbox'), 'NRT');
      await page.findByText(/No matching rows/);
    },
  },
  AllResolved: {
    play: async ({ canvasElement }) => {
      const page = await preview(canvasElement, csv(dateOnly));
      await select(page, 'Filter rows', /^Needs review/);
      await page.findByText(/No unresolved rows/);
    },
  },
  MatchingRows: {
    play: async ({ canvasElement }) => {
      const page = await preview(canvasElement, codeshares, 'byAir-codeshares.csv');
      const row = within(page.getByRole('article', { name: 'CSV row 3' }));
      await userEvent.click(row.getByText(/Possible codeshare: row 2 BA117/));
      await row.findByRole('table');
    },
  },
  KeepSeparate: {
    play: async ({ canvasElement }) => {
      const page = await preview(canvasElement, codeshares, 'byAir-codeshares.csv');
      await select(page, 'Action for row 3', 'Add as a separate flight');
      await select(page, 'Action for row 4', 'Skip row');
    },
  },
  ReplaceMatchingRows: {
    play: async ({ canvasElement }) => {
      const page = await preview(canvasElement, codeshares, 'byAir-codeshares.csv');
      await select(page, 'Action for row 3', 'Use instead of row 2');
      await select(page, 'Action for row 4', 'Use instead of matching rows');
      await expect(page.getByRole('article', { name: 'CSV row 4' })).toHaveTextContent('New');
    },
  },
  CompetingUpdates: {
    args: { flights: [saved] },
    play: async ({ canvasElement }) => {
      const page = await preview(canvasElement, competingUpdates);
      await select(page, 'Action for row 2', /^Update BA117/);
      await select(page, 'Action for row 3', /^Update BA117/);
      await page.findByText(/Another row already updates this saved flight/);
    },
  },
  CorrectingRow: {
    play: async ({ canvasElement }) => {
      const page = await preview(canvasElement, flighty);
      await click(page, 'Review');
      await click(page, 'Edit row 6');
      await page.findByText('Correct row 6');
    },
  },
  AppliedCorrection: {
    play: async ({ canvasElement }) => {
      const page = await preview(canvasElement, csv(invalidDate, upcoming));
      await click(page, 'Review');
      await click(page, 'Edit row 2');
      const date = await page.findByLabelText('Departure date');
      await userEvent.clear(date);
      await userEvent.type(date, '2025-02-28');
      await select(page, /^Canceled/, 'Yes');
      await click(page, 'Apply to preview');
      const row = await page.findByRole('article', { name: 'CSV row 2' });
      await expect(row).toHaveTextContent('2025-02-28');
      await expect(row).toHaveTextContent('Canceled');
      await expect(row).toHaveTextContent('New');
    },
  },
  CanceledCorrection: {
    play: async ({ canvasElement }) => {
      const page = await preview(canvasElement, csv(invalidDate));
      await click(page, 'Edit row 2');
      await userEvent.clear(await page.findByLabelText('Departure date'));
      await click(page, 'Cancel');
      await page.findByText(/2025-02-29/);
    },
  },
  OnePastFlight: {
    play: async ({ canvasElement }) => {
      await confirm(await preview(canvasElement, csv(dateOnly)));
    },
  },
  UpcomingOnly: {
    play: async ({ canvasElement }) => {
      const page = await preview(canvasElement, csv(upcoming));
      await select(page, 'Action for row 2', 'Add as upcoming');
      await confirm(page);
    },
  },
  CanceledOnly: {
    play: async ({ canvasElement }) => {
      await confirm(await preview(canvasElement, csv(canceled)));
    },
  },
  MixedOutcomes: {
    args: { flights: [saved] },
    play: async ({ canvasElement }) => {
      const page = await mixedBatch(canvasElement);
      await page.findByText(/1 unresolved row is excluded/);
    },
  },
  MultipleUpdates: {
    args: {
      flights: [saved, {
        id: id(707), from: 'HND', to: 'CTS', date: dateOnly.Date, number: '', source: 'manual', outcome: 'review',
      }],
    },
    play: async ({ canvasElement }) => {
      const page = await preview(canvasElement, csv(revised, dateOnly, invalidDate, ambiguous));
      await select(page, 'Action for row 2', /^Update BA117/);
      await select(page, 'Action for row 3', /^Update HND to CTS/);
      await confirm(page);
      await page.findByText(/2 saved flights will be updated/);
    },
  },
  ReadyToSave: {
    args: { flights: [saved] },
    globals: { viewport: { value: 'phone', isRotated: false } },
    play: async ({ canvasElement }) => {
      const page = await mixedBatch(canvasElement);
      await userEvent.click(page.getByRole('checkbox', { name: /I flew all 2/ }));
    },
  },
  BackToSelection: {
    args: { flights: [saved] },
    play: async ({ canvasElement }) => {
      const page = await mixedBatch(canvasElement);
      await click(page, 'Back');
      await page.findByRole('button', { name: 'Review 4 flights' });
    },
  },
  LogbookChanged: {
    args: { flights: [saved] },
    render: (args) => <ImportSession {...args} sync={sync} />,
    play: async ({ canvasElement }) => {
      const page = await preview(canvasElement, csv(revised, dateOnly));
      await select(page, 'Action for row 2', /^Update BA117/);
      await confirm(page);
      sync.current?.([{ ...saved, seat: '12C' }]);
      await page.findByText(/Review the selection again before saving/);
      await page.findByText(/Compare the saved flight again before updating/);
    },
  },
  Saving: {
    args: { save: fn<FlightActions['save']>(() => new Promise<void>(() => {})) },
    play: async ({ canvasElement }) => {
      const page = await preview(canvasElement, csv(dateOnly));
      await confirm(page);
      await saveHistory(page);
      await expect(await page.findByRole('button', { name: 'Saving…' })).toBeDisabled();
    },
  },
  SaveFailed: {
    args: {
      save: fn<FlightActions['save']>(async () => {
        throw new Error('Not enough space on this device. Free some storage and try again.');
      }),
    },
    play: async ({ canvasElement }) => {
      const page = await preview(canvasElement, csv(dateOnly, canceled));
      await confirm(page);
      await saveHistory(page);
      await page.findByRole('alert');
    },
  },
  ImportedEntries: {
    args: { flights: [saved] },
    play: async ({ canvasElement }) => {
      const page = await mixedBatch(canvasElement);
      await returnToLogbook(page, saveHistory);
      await page.findByRole('img', { name: 'Private trip' });
    },
  },
  Reimport: {
    play: async ({ canvasElement }) => {
      const batch = csv(dateOnly, canceled);
      const page = await preview(canvasElement, batch);
      await confirm(page);
      await returnToLogbook(page, saveHistory);
      await click(page, 'Import CSV');
      await preview(canvasElement, batch);
      await expect(page.getAllByText('Already in your logbook.')).toHaveLength(2);
    },
  },
  ClosedWithoutSaving: {
    args: { flights: [saved] },
    play: async ({ canvasElement }) => {
      const page = await preview(canvasElement, csv(upcoming));
      await returnToLogbook(page, (page) => userEvent.click(page.getByText('Close')));
    },
  },
} satisfies Record<string, Story>;

export const Playground = { name: 'Upload', ...scenarios(examples, meta.args) };
