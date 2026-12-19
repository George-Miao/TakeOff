import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { SyncButton } from '@/components/SyncButton';
import { scenarios } from './scenarios';

const meta = {
  title: 'Components/Sync/Sync button', component: SyncButton,
  parameters: { layout: 'centered' },
  args: { online: true, busy: false, failed: false, pending: 0, onSync: fn() },
} satisfies Meta<typeof SyncButton>;
export default meta;
type Story = StoryObj<typeof meta>;

const examples = {
  Synced: {},
  Syncing: { args: { busy: true } },
  Pending: { args: { pending: 3 } },
  Offline: { args: { online: false } },
  Failed: { args: { failed: true } },
  FailedWithPendingEdits: { args: { failed: true, pending: 2 } },
  OfflineWithPendingEdits: { args: { online: false, pending: 2 } },
  Transitions: {
    render: function Transitions({ onSync }) {
      const [busy, setBusy] = useState(false);
      useEffect(() => {
        if (!busy) return;
        const timer = window.setTimeout(() => setBusy(false), 800);
        return () => window.clearTimeout(timer);
      }, [busy]);
      function replay() {
        onSync();
        setBusy(true);
      }
      const props = { busy, online: true, failed: false, pending: 0, onSync: replay };
      return (
        <div className="panel row">
          <SyncButton {...props} />
          <SyncButton {...props} pending={3} />
          <SyncButton {...props} failed />
          <SyncButton {...props} online={false} />
        </div>
      );
    },
    async play({ canvasElement }) {
      const canvas = within(canvasElement);
      await userEvent.click(canvas.getByRole('button', { name: /^Synced/ }));
      await expect(canvas.getAllByRole('button', { name: 'Syncing' })).toHaveLength(4);
      for (const name of [/^Synced/, /^Pending changes/, /^Sync failed/, /^Offline/]) {
        const button = await canvas.findByRole('button', { name });
        await expect(button).toBeEnabled();
        await expect(button).toHaveTextContent(/^$/);
      }
    },
  },
} satisfies Record<string, Story>;

export const Playground = { name: 'Sync button', ...scenarios(examples) };
