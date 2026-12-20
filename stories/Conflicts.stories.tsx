import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import type { Conflict } from '@shared/sync';
import { Conflicts } from '@/components/Conflicts';
import { conflicts } from './conflicts';
import { phone } from './scenes';
import { pending } from './store';
import { scenarios } from './scenarios';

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
  title: 'Components/Sync/Conflicts', component: Review, parameters: { layout: 'padded' },
  args: { list: conflicts, result: 'success' },
} satisfies Meta<typeof Review>;
export default meta;
type Story = StoryObj<typeof meta>;

const examples = {
  Multiple: {},
  StatusChecks: {
    args: { list: [{
      id: conflicts[0].id, fields: ['checkFrequency'],
      mine: { ...conflicts[0].mine!, checkFrequency: 'low' },
      server: { ...conflicts[0].mine!, checkFrequency: 'high' },
    }] },
  },
  DeletedHere: { args: { list: [conflicts[1]] } },
  DeletedOnServer: { args: { list: [conflicts[2]] } },
  CreatedTwice: { args: { list: [conflicts[3]] } },
  RestoredBackup: {
    args: { list: [conflicts[4]] },
    globals: phone,
    async play({ canvas }) {
      await expect(canvas.getAllByRole('term').map((field) => field.textContent)).toEqual(['Hidden', 'Muted']);
      for (const change of canvas.getAllByRole('definition')) {
        await expect(within(change).getByRole('deletion')).toHaveTextContent('Not set');
        await expect(within(change).getByRole('insertion')).toHaveTextContent('Yes');
      }
    },
  },
  Resolved: {
    args: { list: [conflicts[1]] },
    async play({ canvasElement }) {
      const canvas = within(canvasElement);
      await userEvent.click(canvas.getByRole('button', { name: 'Keep deletion' }));
      await expect(await canvas.findByText('All conflicts resolved.')).toBeVisible();
    },
  },
  Saving: {
    args: { result: 'busy' },
    async play({ canvasElement }) {
      const canvas = within(canvasElement);
      await userEvent.click(canvas.getByRole('button', { name: 'Keep mine' }));
      await expect(canvas.getByRole('button', { name: 'Use server' })).toBeDisabled();
    },
  },
  ResolutionFailed: {
    args: { result: 'error' },
    async play({ canvasElement }) {
      const canvas = within(canvasElement);
      await userEvent.click(canvas.getByRole('button', { name: 'Use server' }));
      await expect(await canvas.findByRole('alert')).toHaveTextContent(/changed again/);
    },
  },
} satisfies Record<string, Story>;

export const Playground = { name: 'Conflicts', ...scenarios(examples, meta.args) };
