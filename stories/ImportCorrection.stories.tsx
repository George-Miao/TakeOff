import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn, userEvent, within } from 'storybook/test';
import { Correction } from '@/import/Correction';
import '@/import/import.css';
import { now } from './fixtures';
import { ambiguous, byAir, canceled, candidates, csv, diverted, invalidDate, missingFields } from './importData';

const meta = {
  title: 'Import/Correction',
  component: Correction,
  parameters: { layout: 'padded' },
  args: { now, apply: fn(), cancel: fn() },
  argTypes: { now: { control: false }, record: { control: false } },
  decorators: [
    (Story) => <div style={{ maxWidth: 624, marginInline: 'auto' }}><Story /></div>,
  ],
} satisfies Meta<typeof Correction>;
export default meta;
type Story = StoryObj<typeof meta>;

function record(row: Record<string, string>) {
  return candidates(csv(row))[0];
}

export const FullDetailsAndDiversion: Story = { args: { record: record(diverted) } };

export const DateFromSchedule: Story = {
  args: { record: candidates(byAir)[0] },
};

export const CanceledOnPhone: Story = {
  args: { record: record(canceled) },
  globals: { viewport: { value: 'phone', isRotated: false } },
};

export const MissingAndInvalidFields: Story = { args: { record: record(missingFields) } };

export const AirportSuggestions: Story = {
  args: { record: record({ ...invalidDate, Date: '2025-02-28', From: '' }) },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.type(page.getByRole('combobox', { name: 'From' }), 'Heathrow');
    await page.findByRole('option', { name: /^LHR/ });
  },
};

export const RepeatedClockHour: Story = { args: { record: record(ambiguous) } };

export const MissingAndInvalidTimes: Story = {
  args: {
    record: record({
      Date: '', Airline: 'AA', Flight: '2', From: 'LAX', To: 'JFK',
      'Gate Arrival (Scheduled)': '06:00', 'Gate Departure (Actual)': '9 pm',
      'Landing (Actual)': '2025-03-09 02:30',
    }),
  },
};

export const RecheckAfterEditing: Story = {
  args: {
    record: record({
      ...invalidDate, 'Gate Departure (Scheduled)': '2025-02-28 20:50', 'Gate Arrival (Scheduled)': '2025-02-28 19:05',
    }),
  },
  play: async ({ canvasElement }) => {
    const form = within(canvasElement);
    const date = form.getByLabelText('Departure date');
    await userEvent.clear(date);
    await userEvent.type(date, '2025-02-28');
    await userEvent.click(form.getByRole('button', { name: 'Apply to preview' }));
    await form.findByText(/Scheduled gate times are out of order/);
  },
};
