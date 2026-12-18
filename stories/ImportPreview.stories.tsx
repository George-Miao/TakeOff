import type { StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import {
  byAir, byAirLegacy, codeshares, competingUpdates, csv, dateOnly, exclusions, flighty, invalidDate,
  repeats, saved, upcoming,
} from './importData';
import { click, preview, select, wizard } from './ImportWizard';

const meta = { ...wizard, title: 'Import/Preview' };
export default meta;
type Story = StoryObj<typeof meta>;

export const Flighty: Story = {
  play: async ({ canvasElement }) => {
    await preview(canvasElement, flighty);
  },
};

export const ByAir: Story = {
  name: 'byAir - dates at each airport',
  play: async ({ canvasElement }) => {
    const page = await preview(canvasElement, byAir, 'byAir.csv');
    const first = within(page.getByRole('article', { name: 'CSV row 2' }));
    await userEvent.click(first.getByText('Flight details'));
    await first.findByText('Actual gate arrival');
  },
};

export const ClockOnly: Story = {
  name: 'byAir - clock-only export',
  play: async ({ canvasElement }) => {
    await preview(canvasElement, byAirLegacy, 'byAir-history.csv');
  },
};

export const LargeExport: Story = {
  play: async ({ canvasElement }) => {
    // More than 50 rows exercises the asynchronous checking pass before preview.
    const rows = Array.from({ length: 52 }, (_, i) => ({
      Date: new Date(Date.UTC(2025, 0, 3 + i * 7)).toISOString().slice(0, 10),
      Airline: 'KL', Flight: i % 2 ? '982' : '981', From: i % 2 ? 'LCY' : 'AMS', To: i % 2 ? 'AMS' : 'LCY',
    }));
    const page = await preview(canvasElement, csv(...rows), 'Weekly commutes - Flighty 2025.csv');
    await page.findByText(/Flighty · 52 rows/);
  },
};

export const FileChanged: Story = {
  play: async ({ canvasElement }) => {
    await click(await preview(canvasElement, byAir, 'byAir.csv'), 'Change file');
    const page = await preview(canvasElement, csv(upcoming), 'Next trip.csv');
    await page.findByText(/Flighty · 1 row$/);
  },
};

export const NothingImportable: Story = {
  play: async ({ canvasElement }) => {
    await preview(canvasElement, exclusions, 'Damaged export.csv');
  },
};

export const AlreadySavedAndRepeated: Story = {
  args: { flights: [saved] },
  play: async ({ canvasElement }) => {
    await preview(canvasElement, repeats);
  },
};

export const NeedsReview: Story = {
  play: async ({ canvasElement }) => {
    const page = await preview(canvasElement, byAir, 'byAir.csv');
    await click(page, 'Review');
    await page.findByText(/Needs review \(2\)/);
  },
};

export const SearchByDiversion: Story = {
  play: async ({ canvasElement }) => {
    const page = await preview(canvasElement, flighty);
    await select(page, 'Filter rows', /^Included/);
    await userEvent.type(page.getByRole('searchbox'), 'ord');
    await page.findByText((_, node) => node?.textContent === 'Diverted to ORD', { selector: 'small' });
  },
};

export const SkippedOnPhone: Story = {
  globals: { viewport: { value: 'phone', isRotated: false } },
  play: async ({ canvasElement }) => {
    const page = await preview(canvasElement, flighty, 'Flighty - all trips from 2024 to 2026.csv');
    await select(page, 'Filter rows', /^Skipped/);
  },
};

export const NoSearchResults: Story = {
  play: async ({ canvasElement }) => {
    const page = await preview(canvasElement, flighty);
    await userEvent.type(page.getByRole('searchbox'), 'NRT');
    await page.findByText(/No matching rows/);
  },
};

export const AllResolved: Story = {
  play: async ({ canvasElement }) => {
    const page = await preview(canvasElement, csv(dateOnly));
    await select(page, 'Filter rows', /^Needs review/);
    await page.findByText(/No unresolved rows/);
  },
};

export const MatchingRows: Story = {
  play: async ({ canvasElement }) => {
    const page = await preview(canvasElement, codeshares, 'byAir-codeshares.csv');
    const row = within(page.getByRole('article', { name: 'CSV row 3' }));
    await userEvent.click(row.getByText(/Possible codeshare: row 2 BA117/));
    await row.findByRole('table');
  },
};

export const KeepSeparate: Story = {
  play: async ({ canvasElement }) => {
    const page = await preview(canvasElement, codeshares, 'byAir-codeshares.csv');
    await select(page, 'Action for row 3', 'Add as a separate flight');
    await select(page, 'Action for row 4', 'Skip row');
  },
};

export const ReplaceMatchingRows: Story = {
  play: async ({ canvasElement }) => {
    const page = await preview(canvasElement, codeshares, 'byAir-codeshares.csv');
    await select(page, 'Action for row 3', 'Use instead of row 2');
    await select(page, 'Action for row 4', 'Use instead of matching rows');
    await expect(page.getByRole('article', { name: 'CSV row 4' })).toHaveTextContent('New');
  },
};

export const CompetingUpdates: Story = {
  args: { flights: [saved] },
  play: async ({ canvasElement }) => {
    const page = await preview(canvasElement, competingUpdates);
    await select(page, 'Action for row 2', /^Update BA117/);
    await select(page, 'Action for row 3', /^Update BA117/);
    await page.findByText(/Another row already updates this saved flight/);
  },
};

export const CorrectingRow: Story = {
  play: async ({ canvasElement }) => {
    const page = await preview(canvasElement, flighty);
    await click(page, 'Review');
    await click(page, 'Edit row 6');
    await page.findByText('Correct row 6');
  },
};

export const AppliedCorrection: Story = {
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
};

export const CanceledCorrection: Story = {
  play: async ({ canvasElement }) => {
    const page = await preview(canvasElement, csv(invalidDate));
    await click(page, 'Edit row 2');
    await userEvent.clear(await page.findByLabelText('Departure date'));
    await click(page, 'Cancel');
    await page.findByText(/2025-02-29/);
  },
};
