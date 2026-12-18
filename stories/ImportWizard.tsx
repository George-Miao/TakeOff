import { useImperativeHandle, useState, type ComponentProps, type Ref } from 'react';
import { FileSpreadsheet } from 'lucide-react';
import type { Meta, StoryContext } from '@storybook/react-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { Flight } from '@shared/model';
import { Dialog, DialogPresence } from '@/components/Dialog';
import { Entries } from '@/history/Entries';
import { ImportFlights } from '@/import/ImportFlights';
import '@/history/logbook.css';
import '@/travel/flights.css';

interface SessionProps extends ComponentProps<typeof ImportFlights> {
  sync?: Ref<(flights: Flight[]) => void>;
}

// The production wizard closes on success. Keep the saved rows in this story only,
// so the real entries list and a subsequent reimport see exactly what was committed.
export function ImportSession({ flights, save, close, sync }: SessionProps) {
  const [open, setOpen] = useState(true);
  const [book, setBook] = useState(flights);
  useImperativeHandle(sync, () => setBook, []);

  function dismiss() {
    setOpen(false);
    close();
  }
  async function commit(rows: Flight[]) {
    await save(rows);
    setBook((previous) => {
      const next = new Map(previous.map((flight) => [flight.id, flight]));
      for (const flight of rows) next.set(flight.id, flight);
      return [...next.values()];
    });
  }

  return (
    <>
      {!open && (
        <div className="stack lb">
          <button type="button" className="btn" onClick={() => setOpen(true)}>
            <FileSpreadsheet size={17} aria-hidden /> Import CSV
          </button>
          {book.length > 0 && <Entries flights={book} inspect={fn()} edit={fn()} />}
        </div>
      )}
      <DialogPresence>
        {open && (
          <Dialog title="Import flight history" close={dismiss}>
            <ImportFlights flights={book} save={commit} close={dismiss} />
          </Dialog>
        )}
      </DialogPresence>
    </>
  );
}

export const wizard = {
  component: ImportFlights,
  parameters: { layout: 'padded' },
  argTypes: { flights: { control: false } },
  args: { flights: [], save: fn<SessionProps['save']>(async () => { }), close: fn() },
  render: (props: ComponentProps<typeof ImportFlights>) => <ImportSession {...props} />,
} satisfies Meta<typeof ImportFlights>;

export function file(text: string, name = 'Flighty.csv') {
  return new File([text], name, { type: 'text/csv' });
}

export async function upload(canvas: HTMLElement, source: File) {
  const page = within(canvas.ownerDocument.body);
  const input = await page.findByLabelText('Choose a CSV file');
  await userEvent.upload(input, source);
  return page;
}

export async function preview(canvas: HTMLElement, text: string, name?: string) {
  const page = await upload(canvas, file(text, name));
  await page.findByRole('button', { name: 'Change file' });
  return page;
}

export type Page = StoryContext['canvas'];

export async function click(page: Page, name: string | RegExp) {
  await userEvent.click(await page.findByRole('button', { name }));
}

export async function select(page: Page, name: string | RegExp, option: string | RegExp) {
  const trigger = page.getByRole('combobox', { name });
  trigger.scrollIntoView({ block: 'center' });
  await userEvent.click(trigger);
  const list = await page.findByRole('listbox', { name });
  await userEvent.click(await within(list).findByRole('option', { name: option }));
  await waitFor(() => expect(list).not.toBeVisible());
}

export async function confirm(page: Page) {
  await click(page, /^Review \d+ flights?$/);
  await page.findByText('Confirm your import');
}
