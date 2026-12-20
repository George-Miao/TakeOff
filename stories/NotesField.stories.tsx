import type { Meta, StoryObj } from '@storybook/react-vite';
import { NotesField } from '@/components/NotesField';
import { phone } from './scenes';
import { scenarios } from './scenarios';

const meta = {
  title: 'Components/Editor/Notes field', component: NotesField,
  parameters: { layout: 'padded' },
  decorators: [(Story) => <div style={{ maxWidth: 540 }}><Story /></div>],
  args: { defaultValue: '', disabled: false, readOnly: false, rows: 3 },
} satisfies Meta<typeof NotesField>;
export default meta;
type Story = StoryObj<typeof meta>;

const Populated: Story = { args: { defaultValue: 'Window seat, left side.\nCollect luggage at carousel 12.' } };

const examples = {
  Empty: {},
  Populated,
  ReadOnly: { args: { ...Populated.args, readOnly: true } },
  Disabled: { args: { ...Populated.args, disabled: true } },
  Overflow: { args: { defaultValue: 'Transfer to Terminal 5.\n乗り継ぎ便 · 서울 · São Paulo\n'.repeat(12) }, globals: phone },
  AtLimit: { args: { maxLength: 10000, defaultValue: 'Flight 12 '.repeat(1000) } },
} satisfies Record<string, Story>;

export const Playground = { name: 'Notes field', ...scenarios(examples, meta.args) };
