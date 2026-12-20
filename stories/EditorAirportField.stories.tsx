import { type ComponentProps, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, waitFor } from 'storybook/test';
import { AirportField } from '@/travel/AirportField';
import { portal } from './editor';
import { EditorFrame } from './EditorFrame';
import { scenarios } from './scenarios';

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
  title: 'Components/Editor/Airport field',
  component: AirportField,
  parameters: { layout: 'padded' },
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

const examples = {
  Empty: {},
  KnownAirport: { args: { value: 'JFK' } },
  FourLetterCode: { args: { value: 'RJTT' } },
  OptionalDiversion: { args: { label: 'Diverted to', optional: true, manual: true } },
  ImportTimeZone: {
    args: { value: 'KTM', describe: (item) => `${item.name} · ${item.tz}` },
  },
  UnknownManualCode: { args: { value: 'Z9Z9', manual: true } },
  UnknownSearchCode: { args: { value: 'Z9Z9' } },
  NoSuggestions: { args: { value: 'No such airport' } },
  CitySuggestions: {
    args: { value: 'London' },
    play: async ({ canvas, canvasElement }) => {
      await userEvent.click(canvas.getByRole('combobox'));
      await portal(canvasElement).findByRole('listbox');
    },
  },
  MetroCodeByKeyboard: {
    play: async ({ canvas, canvasElement }) => {
      await userEvent.type(canvas.getByRole('combobox'), 'tyo');
      await portal(canvasElement).findByRole('option', { name: /HND/ });
      await userEvent.keyboard('{ArrowDown}');
    },
  },
  SelectedFromSuggestions: {
    play: async ({ canvas, canvasElement }) => {
      const input = canvas.getByRole('combobox');
      await userEvent.type(input, 'montreal');
      const result = await portal(canvasElement).findByRole('option', { name: /YUL/ });
      await userEvent.click(result);
      await waitFor(() => expect(input).toHaveValue('YUL'));
    },
  },
  DismissedSuggestions: {
    play: async ({ canvas, canvasElement }) => {
      await userEvent.type(canvas.getByRole('combobox'), 'ny');
      const menu = await portal(canvasElement).findByRole('listbox');
      await userEvent.keyboard('{Escape}');
      await waitFor(() => expect(menu).not.toBeVisible());
      await canvas.findByText('Choose an airport or enter its code.');
    },
  },
} satisfies Record<string, Story>;

export const Playground = { name: 'Airport field', ...scenarios(examples, meta.args) };
