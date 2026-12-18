import { type ComponentProps, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, waitFor } from 'storybook/test';
import { AirportField } from '@/travel/AirportField';
import { portal } from './editor';
import { EditorFrame } from './EditorFrame';

function EditableAirport(props: ComponentProps<typeof AirportField>) {
  const [value, setValue] = useState(props.value);
  return (
    <AirportField {...props} value={value} onChange={(next) => {
      setValue(next);
      props.onChange(next);
    }} />
  );
}

const meta = {
  title: 'Forms/Airport field',
  component: AirportField,
  parameters: { layout: 'padded', controls: { include: ['label', 'value', 'manual', 'optional'] } },
  args: { label: 'From', value: '', onChange: fn(), manual: false, optional: false },
  render: (args) => (
    <EditorFrame>
      <div style={{ maxWidth: 306 }}>
        <EditableAirport key={args.value} {...args} />
      </div>
    </EditorFrame>
  ),
} satisfies Meta<typeof AirportField>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {};
export const KnownAirport: Story = { args: { value: 'JFK' } };
export const FourLetterCode: Story = { args: { value: 'RJTT' } };
export const OptionalDiversion: Story = { args: { label: 'Diverted to', optional: true, manual: true } };
export const ImportTimeZone: Story = {
  args: { value: 'KTM', describe: (item) => `${item.name} · ${item.tz}` },
};
export const UnknownManualCode: Story = { args: { value: 'Z9Z9', manual: true } };
export const UnknownSearchCode: Story = { args: { value: 'Z9Z9' } };
export const NoSuggestions: Story = { args: { value: 'No such airport' } };

export const CitySuggestions: Story = {
  args: { value: 'London' },
  play: async ({ canvas, canvasElement }) => {
    await userEvent.click(canvas.getByRole('combobox'));
    await portal(canvasElement).findByRole('listbox');
  },
};

export const MetroCodeByKeyboard: Story = {
  play: async ({ canvas, canvasElement }) => {
    await userEvent.type(canvas.getByRole('combobox'), 'tyo');
    await portal(canvasElement).findByRole('option', { name: /HND/ });
    await userEvent.keyboard('{ArrowDown}');
  },
};

export const SelectedFromSuggestions: Story = {
  play: async ({ canvas, canvasElement }) => {
    const input = canvas.getByRole('combobox');
    await userEvent.type(input, 'montreal');
    const result = await portal(canvasElement).findByRole('option', { name: /YUL/ });
    await userEvent.click(result);
    await waitFor(() => expect(input).toHaveValue('YUL'));
  },
};

export const DismissedSuggestions: Story = {
  play: async ({ canvas, canvasElement }) => {
    await userEvent.type(canvas.getByRole('combobox'), 'ny');
    const menu = await portal(canvasElement).findByRole('listbox');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(menu).not.toBeVisible());
    await canvas.findByText('Choose an airport or enter its code.');
  },
};
