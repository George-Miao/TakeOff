import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { flightPath, paths } from '@shared/navigation';
import { Owner } from '@/pages/Owner';
import { Dashboard } from '@/components/Dashboard';
import { conflicts } from './conflicts';
import { id } from './fixtures';
import { phone, scene, visible } from './scenes';
import { scenarios } from './scenarios';

const meta = {
  title: 'Views/Dashboard', component: Owner, subcomponents: { Dashboard },
  parameters: { session: {} },
} satisfies Meta<typeof Owner>;
export default meta;
type Story = StoryObj<typeof meta>;

const ConflictingChanges = scene({ conflicts });

const DeepLink = scene({}, flightPath(id(1)));

const examples = {
  Synced: {
    async play({ canvasElement }) {
      await expect(await within(canvasElement).findByRole('button', { name: 'Synced. Refresh now' })).toBeEnabled();
    },
  },
  OpeningDevice: scene({ device: 'opening' }),
  OpeningFlights: scene({ loading: true }),
  OpeningLogbook: scene({ loading: true }, paths.logbook),
  OpeningSettings: scene({ loading: true }, paths.settings),
  StorageUnavailable: scene({ loading: true, error: 'Allow browser storage for TakeOff, then reload.' }),
  CompactNavigation: {
    ...scene({}, paths.logbook),
    globals: { viewport: { value: 'desktop', isRotated: false } },
    async play({ canvasElement }) {
      const canvas = within(canvasElement);
      const entries = await canvas.findByRole('region', { name: 'Logbook entries' });
      entries.scrollIntoView({ block: 'center' });
    },
  },
  Syncing: scene({ sync: 'busy' }),
  Offline: scene({ online: false }),
  OfflineEdits: { ...scene({ online: false, pending: 4 }), globals: phone },
  PendingChanges: scene({ pending: 3 }),
  SyncFailed: scene({ error: 'Could not synchronize flights. The server rejected an edit.' }),
  ServerUnavailable: scene({ sync: 'failed' }),
  StorageFull: scene({ device: 'full' }),
  ConflictingChanges,
  ReviewConflicts: {
    ...ConflictingChanges,
    async play({ canvasElement }) {
      await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Review changes' }));
      await visible(await within(canvasElement.ownerDocument.body).findByRole('dialog', { name: 'Review changes' }));
    },
  },
  DeepLink,
  RefreshFlight: {
    ...DeepLink,
    async play({ canvasElement }) {
      const body = within(canvasElement.ownerDocument.body);
      const refresh = await body.findByRole('button', { name: 'Refresh flight status' });
      refresh.scrollIntoView({ block: 'center' });
      await userEvent.click(refresh);
      await visible(await body.findByRole('button', { name: 'Flight status refreshed' }));
    },
  },
  RecordedFlight: scene({}, flightPath(id(100))),
  UnknownFlight: scene({}, flightPath(id(9999))),
  AddFlight: {
    async play({ canvasElement }) {
      await userEvent.click((await within(canvasElement).findAllByRole('button', { name: 'Add flight' }))[0]);
      await visible(await within(canvasElement.ownerDocument.body).findByRole('dialog', { name: /Add flight/ }));
    },
  },
  ImportHistory: {
    ...scene({}, paths.settings),
    async play({ canvasElement }) {
      await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Import CSV' }));
      await visible(await within(canvasElement.ownerDocument.body).findByRole('dialog', { name: 'Import flight history' }));
    },
  },
  NestedEditor: {
    ...DeepLink, globals: phone,
    async play({ canvasElement }) {
      const body = within(canvasElement.ownerDocument.body);
      await userEvent.click(await body.findByRole('button', { name: 'Edit flight' }));
      await visible(await body.findByRole('dialog', { name: 'Edit flight' }));
    },
  },
} satisfies Record<string, Story>;

export const Playground = { name: 'Dashboard', ...scenarios(examples) };
