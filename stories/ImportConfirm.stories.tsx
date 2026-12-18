import { createRef } from 'react';
import type { StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, waitFor } from 'storybook/test';
import type { Flight, FlightActions } from '@shared/model';
import { id } from './fixtures';
import { ambiguous, canceled, csv, dateOnly, invalidDate, revised, saved, upcoming } from './importData';
import { click, confirm, ImportSession, preview, select, wizard, type Page } from './ImportWizard';

const meta = { ...wizard, title: 'Import/Confirmation' };
export default meta;
type Story = StoryObj<typeof meta>;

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

export const OnePastFlight: Story = {
  play: async ({ canvasElement }) => {
    await confirm(await preview(canvasElement, csv(dateOnly)));
  },
};

export const UpcomingOnly: Story = {
  play: async ({ canvasElement }) => {
    const page = await preview(canvasElement, csv(upcoming));
    await select(page, 'Action for row 2', 'Add as upcoming');
    await confirm(page);
  },
};

export const CanceledOnly: Story = {
  play: async ({ canvasElement }) => {
    await confirm(await preview(canvasElement, csv(canceled)));
  },
};

export const MixedOutcomes: Story = {
  args: { flights: [saved] },
  play: async ({ canvasElement }) => {
    const page = await mixedBatch(canvasElement);
    await page.findByText(/1 unresolved row is excluded/);
  },
};

export const MultipleUpdates: Story = {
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
};

export const ReadyToSave: Story = {
  args: { flights: [saved] },
  globals: { viewport: { value: 'phone', isRotated: false } },
  play: async ({ canvasElement }) => {
    const page = await mixedBatch(canvasElement);
    await userEvent.click(page.getByRole('checkbox', { name: /I flew all 2/ }));
  },
};

export const BackToSelection: Story = {
  args: { flights: [saved] },
  play: async ({ canvasElement }) => {
    const page = await mixedBatch(canvasElement);
    await click(page, 'Back');
    await page.findByRole('button', { name: 'Review 4 flights' });
  },
};

export const LogbookChanged: Story = {
  args: { flights: [saved] },
  play: async ({ mount, args, canvasElement }) => {
    const sync = createRef<(flights: Flight[]) => void>();
    await mount(<ImportSession {...args} sync={sync} />);
    const page = await preview(canvasElement, csv(revised, dateOnly));
    await select(page, 'Action for row 2', /^Update BA117/);
    await confirm(page);
    sync.current?.([{ ...saved, seat: '12C' }]);
    await page.findByText(/Review the selection again before saving/);
    await page.findByText(/Compare the saved flight again before updating/);
  },
};

export const Saving: Story = {
  args: { save: fn<FlightActions['save']>(() => new Promise<void>(() => {})) },
  play: async ({ canvasElement }) => {
    const page = await preview(canvasElement, csv(dateOnly));
    await confirm(page);
    await saveHistory(page);
    await expect(await page.findByRole('button', { name: 'Saving…' })).toBeDisabled();
  },
};

export const SaveFailed: Story = {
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
};

export const ImportedEntries: Story = {
  args: { flights: [saved] },
  play: async ({ canvasElement }) => {
    const page = await mixedBatch(canvasElement);
    await returnToLogbook(page, saveHistory);
    await page.findByRole('img', { name: 'Private trip' });
  },
};

export const Reimport: Story = {
  play: async ({ canvasElement }) => {
    const batch = csv(dateOnly, canceled);
    const page = await preview(canvasElement, batch);
    await confirm(page);
    await returnToLogbook(page, saveHistory);
    await click(page, 'Import CSV');
    await preview(canvasElement, batch);
    await expect(page.getAllByText('Already in your logbook.')).toHaveLength(2);
  },
};

export const ClosedWithoutSaving: Story = {
  args: { flights: [saved] },
  play: async ({ canvasElement }) => {
    const page = await preview(canvasElement, csv(upcoming));
    await returnToLogbook(page, (page) => userEvent.click(page.getByText('Close')));
  },
};
