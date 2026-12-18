import type { Meta, StoryObj } from '@storybook/react-vite';
import { NotesField } from '@/components/NotesField';
import { phone } from './scenes';

const meta = {
  title: 'Components/Notes field', component: NotesField,
  parameters: { layout: 'padded' },
  decorators: [(Story) => <div style={{ maxWidth: 540 }}><Story /></div>],
  args: { defaultValue: '', disabled: false, readOnly: false, rows: 3 },
} satisfies Meta<typeof NotesField>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Empty: Story = {};
export const Populated: Story = { args: { defaultValue: 'Window seat, left side.\nCollect luggage at carousel 12.' } };
export const ReadOnly: Story = { args: { ...Populated.args, readOnly: true } };
export const Disabled: Story = { args: { ...Populated.args, disabled: true } };
export const Overflow: Story = { args: { defaultValue: 'Transfer to Terminal 5.\n乗り継ぎ便 · 서울 · São Paulo\n'.repeat(12) }, globals: phone };
export const AtLimit: Story = { args: { maxLength: 10000, defaultValue: 'Flight 12 '.repeat(1000) } };
