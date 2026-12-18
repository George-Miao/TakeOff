import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import type { Conflict } from '@shared/sync';
import { Conflicts } from '@/components/Conflicts';
import { conflicts } from './conflicts';
import { phone } from './scenes';
import { pending } from './store';

function Review({ list, result }: { list: Conflict[]; result: 'success' | 'busy' | 'error' }) {
  const [remaining, setRemaining] = useState(list);
  return (
    <div style={{ maxWidth: 640 }}>
      <Conflicts list={remaining} decide={async (id) => {
        if (result === 'busy') return pending();
        if (result === 'error') throw new Error('This record has changed again. Sync before choosing a version.');
        setRemaining(remaining.filter((item) => item.id !== id));
      }} />
    </div>
  );
}
const meta = {
  title: 'Components/Conflicts', component: Review, parameters: { layout: 'padded' },
  args: { list: conflicts, result: 'success' },
} satisfies Meta<typeof Review>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Multiple: Story = {};
export const DeletedHere: Story = { args: { list: [conflicts[1]] } };
export const DeletedOnServer: Story = { args: { list: [conflicts[2]] } };
export const CreatedTwice: Story = { args: { list: [conflicts[3]] } };
export const RestoredBackup: Story = {
  args: { list: [conflicts[4]] },
  globals: phone,
  async play({ canvas }) {
    await expect(canvas.getAllByRole('term').map((field) => field.textContent)).toEqual(['Hidden', 'Muted']);
    for (const change of canvas.getAllByRole('definition')) {
      await expect(within(change).getByRole('deletion')).toHaveTextContent('Not set');
      await expect(within(change).getByRole('insertion')).toHaveTextContent('Yes');
    }
  },
};
export const Resolved: Story = {
  args: { list: [conflicts[1]] },
  async play({ canvasElement }) {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Keep deletion' }));
    await expect(await canvas.findByText('All conflicts resolved.')).toBeVisible();
  },
};
export const Saving: Story = {
  args: { result: 'busy' },
  async play({ canvasElement }) {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Keep mine' }));
    await expect(canvas.getByRole('button', { name: 'Use server' })).toBeDisabled();
  },
};
export const ResolutionFailed: Story = {
  args: { result: 'error' },
  async play({ canvasElement }) {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Use server' }));
    await expect(await canvas.findByRole('alert')).toHaveTextContent(/changed again/);
  },
};
