import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { flightPath, paths } from '@shared/navigation';
import { Owner } from '@/pages/Owner';
import { Dashboard } from '@/components/Dashboard';
import { conflicts } from './conflicts';
import { id } from './fixtures';
import { phone, scene, visible } from './scenes';

const meta = {
  title: 'Views/Dashboard', component: Owner, subcomponents: { Dashboard },
  parameters: { session: {} },
} satisfies Meta<typeof Owner>;
export default meta;
type Story = StoryObj<typeof meta>;

export const OpeningDevice = scene({ device: 'opening' });
export const OpeningFlights = scene({ loading: true });
export const OpeningLogbook = scene({ loading: true }, paths.logbook);
export const OpeningSettings = scene({ loading: true }, paths.settings);
export const StorageUnavailable = scene({ loading: true, error: 'Allow browser storage for TakeOff, then reload.' });
export const Synced: Story = {
  async play({ canvasElement }) {
    await expect(await within(canvasElement).findByRole('button', { name: 'Synced. Refresh now' })).toBeEnabled();
  },
};
export const CompactNavigation: Story = {
  ...scene({}, paths.logbook),
  globals: { viewport: { value: 'desktop', isRotated: false } },
  async play({ canvasElement }) {
    const canvas = within(canvasElement);
    const entries = await canvas.findByRole('region', { name: 'Logbook entries' });
    entries.scrollIntoView({ block: 'center' });
  },
};
export const Syncing = scene({ sync: 'busy' });
export const Offline = scene({ online: false });
export const OfflineEdits = { ...scene({ online: false, pending: 4 }), globals: phone };
export const PendingChanges = scene({ pending: 3 });
export const SyncFailed = scene({ error: 'Could not synchronize flights. The server rejected an edit.' });
export const ServerUnavailable = scene({ sync: 'failed' });
export const StorageFull = scene({ device: 'full' });
export const ConflictingChanges = scene({ conflicts });
export const ReviewConflicts: Story = {
  ...ConflictingChanges,
  async play({ canvasElement }) {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Review changes' }));
    await visible(await within(canvasElement.ownerDocument.body).findByRole('dialog', { name: 'Review changes' }));
  },
};
export const DeepLink = scene({}, flightPath(id(1)));
export const RecordedFlight = scene({}, flightPath(id(100)));
export const UnknownFlight = scene({}, flightPath(id(9999)));
export const AddFlight: Story = {
  async play({ canvasElement }) {
    await userEvent.click((await within(canvasElement).findAllByRole('button', { name: 'Add flight' }))[0]);
    await visible(await within(canvasElement.ownerDocument.body).findByRole('dialog', { name: /Add flight/ }));
  },
};
export const ImportHistory: Story = {
  ...scene({}, paths.settings),
  async play({ canvasElement }) {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Import CSV' }));
    await visible(await within(canvasElement.ownerDocument.body).findByRole('dialog', { name: 'Import flight history' }));
  },
};
export const NestedEditor: Story = {
  ...DeepLink, globals: phone,
  async play({ canvasElement }) {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(await body.findByRole('button', { name: 'Edit flight' }));
    await visible(await body.findByRole('dialog', { name: 'Edit flight' }));
  },
};
