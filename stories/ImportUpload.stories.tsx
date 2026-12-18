import type { StoryObj } from '@storybook/react-vite';
import { expect, fireEvent, within } from 'storybook/test';
import { byAir, flighty } from './importData';
import { file, upload, wizard } from './ImportWizard';

const meta = { ...wizard, title: 'Import/Upload' };
export default meta;
type Story = StoryObj<typeof meta>;

export const ChooseFile: Story = {};

export const Dragging: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await fireEvent.dragOver(await page.findByLabelText('Choose a CSV file'));
  },
};

export const MultipleFiles: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(file(flighty));
    dataTransfer.items.add(file(byAir, 'byAir.csv'));
    await fireEvent.drop(await page.findByLabelText('Choose a CSV file'), { dataTransfer });
    await page.findByText('Choose one CSV export at a time.');
  },
};

export const ReadingFile: Story = {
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
};

function rejected(text: string, reason: RegExp): Story['play'] {
  return async ({ canvasElement }) => {
    const page = await upload(canvasElement, file(text));
    await expect(await page.findByRole('alert')).toHaveTextContent(reason);
  };
}

export const EmptyFile: Story = { play: rejected('', /CSV is empty/) };
export const HeaderOnly: Story = { play: rejected('Date,Airline,Flight,From,To\n', /no flight rows/) };
export const BinaryFile: Story = { play: rejected('PK\0\0', /UTF-8 CSV/) };
export const UnsupportedExport: Story = {
  play: rejected('Day,Carrier,Route\n2024-06-01,BA,LHR-JFK', /Header not recognized/),
};
export const DuplicateColumn: Story = {
  play: rejected('Date,Airline,Flight,From,To,Seat,Seat', /appears twice/),
};
export const MalformedHeader: Story = {
  play: rejected('Date,Airline,Flight,From,To,"Notes\n2024-06-01,BA,117,LHR,JFK,', /Check the CSV header/),
};
