import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { SyncButton } from '@/components/SyncButton';

const meta = {
  title: 'Components/SyncButton', component: SyncButton,
  parameters: { layout: 'centered' },
  args: { online: true, busy: false, failed: false, pending: 0, onSync: fn() },
} satisfies Meta<typeof SyncButton>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Synced: Story = {};
export const Syncing: Story = { args: { busy: true } };
export const Pending: Story = { args: { pending: 3 } };
export const Offline: Story = { args: { online: false } };
export const Failed: Story = { args: { failed: true } };
export const FailedWithPendingEdits: Story = { args: { failed: true, pending: 2 } };
export const OfflineWithPendingEdits: Story = { args: { online: false, pending: 2 } };

export const Transitions: Story = {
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
};
