import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { http } from 'msw';
import { alertEvents, defaults } from '@shared/model';
import { paths } from '@shared/navigation';
import { Owner } from '@/pages/Owner';
import { Preferences } from '@/pages/Settings';
import { flight, history, onward, report } from './fixtures';
import { failure } from './network';
import { narrow, openDropdown, phone, scene, visible } from './scenes';
import { overview, pending, traveler } from './store';

const meta = {
  title: 'Views/Settings', component: Owner, subcomponents: { Preferences },
  parameters: { path: paths.settings, session: {} },
} satisfies Meta<typeof Owner>;
export default meta;
type Story = StoryObj<typeof meta>;

async function click(canvas: HTMLElement, name: string) {
  await userEvent.click(await within(canvas).findByRole('button', { name }));
}
async function toggleTrips(canvas: HTMLElement) {
  await userEvent.click(await within(canvas).findByRole('switch', { name: /Show trips/ }));
}
async function chooseBackup(canvas: HTMLElement) {
  const backup = { version: 1, settings: defaults, flights: history, tracks: [] };
  const file = new File([JSON.stringify(backup)], 'TakeOff-demo.json', { type: 'application/json' });
  await userEvent.upload(await within(canvas).findByLabelText(/Choose backup/), file);
}

export const Private: Story = {};
export const OnPhone: Story = { globals: phone };
export const SharingTrips = scene({ data: { settings: { ...defaults, showTrips: true } } });
export const SharingStatistics = scene({ data: { settings: { ...defaults, showStats: true } } });
export const FullyShared = scene({ data: { settings: { ...defaults, ...traveler, showTrips: true, showStats: true } } });
export const ProfileOnPhone: Story = { ...FullyShared, globals: phone };
export const CopiedProfile: Story = {
  ...FullyShared,
  async play({ canvasElement }) {
    await click(canvasElement, 'Copy link');
    await visible(await within(canvasElement).findByRole('button', { name: 'Copied' }));
  },
};
export const Saving: Story = {
  parameters: { msw: { handlers: [http.post('/api/settings', pending)] } },
  play: ({ canvasElement }) => toggleTrips(canvasElement),
};
export const SaveFailed: Story = {
  parameters: { msw: { handlers: [http.post('/api/settings', () => failure('Could not save sharing preferences.'))] } },
  async play({ canvasElement }) {
    await toggleTrips(canvasElement);
    await expect(await within(canvasElement).findByRole('alert')).toHaveTextContent('Could not save sharing preferences.');
  },
};
export const McpUnissued: Story = {
  async play({ canvasElement }) {
    await visible(await within(canvasElement).findByRole('button', { name: 'Generate token' }));
  },
};
export const McpGenerated: Story = {
  globals: narrow,
  async play({ canvasElement }) {
    await click(canvasElement, 'Generate token');
    await visible(await within(canvasElement).findByRole('textbox', { name: 'Bearer token' }));
  },
};
export const McpIssued: Story = {
  async play({ canvasElement }) {
    await click(canvasElement, 'Generate token');
    await click(canvasElement, 'Dismiss token');
    await visible(await within(canvasElement).findByRole('button', { name: 'Rotate token' }));
  },
};
export const McpUnavailable: Story = {
  parameters: { msw: { handlers: [http.get('/api/mcp/token', () => failure('Could not check MCP access.'))] } },
  async play({ canvasElement }) {
    await visible(await within(canvasElement).findByRole('button', { name: 'Retry' }));
  },
};
export const Offline = scene({ online: false });
export const UnsyncedEdits = scene({ pending: 3 });
export const OfflineStorageUnavailable = scene({ worker: false });
export const AllAlerts = scene({ push: 'subscribed', data: { settings: { ...defaults, events: [...alertEvents], delayMinutes: 5 } } });
export const NoAlerts = scene({ data: { settings: { ...defaults, events: [] } } });
export const PushNotConfigured = scene({ data: { health: { alerts: false, publicKey: '', message: 'Flight alerts are disabled.' } } });
export const PushUnavailable = scene({ push: 'unavailable' });
export const ReadPermissionsFailed = scene({ push: 'error' });
export const PermissionDenied: Story = {
  ...scene({ push: 'denied' }),
  async play({ canvasElement }) {
    await click(canvasElement, 'Enable on this device');
    await expect(await within(canvasElement).findByRole('alert')).toHaveTextContent('Allow notifications');
  },
};
export const SubscriptionFailed: Story = {
  parameters: { msw: { handlers: [http.post('/api/push', () => failure('Could not register this device.'))] } },
  async play({ canvasElement }) {
    await click(canvasElement, 'Enable on this device');
    await expect(await within(canvasElement).findByRole('alert')).toHaveTextContent('Could not register this device.');
  },
};
const oslo = flight({ from: 'OSL', number: 'SK805', airline: 'SAS' });
export const RegionalProviders = scene({
  flights: [oslo, ...onward],
  data: {
    reports: { [oslo.id]: [report({ source: 'Avinor', gate: 'F16' })] },
    contact: 'operations@example.test',
    usage: { provider: 'AeroDataBox', enabled: true, used: 30, limit: 200, china: true, chinaCalls: 14, japan: true },
  }
});
export const NoProviderKeys = scene({
  data: {
    usage: { provider: 'AeroDataBox', enabled: false, used: 0, limit: 200, china: false, chinaCalls: 0, japan: false },
  }
});
export const AllowanceExhausted = scene({ data: { usage: { ...overview.usage, used: overview.usage.limit } } });
export const NoEligibleFlight = scene({ flights: onward });
export const SingleEligibleFlight = scene({ flights: [flight()] });
export const SelectFlight: Story = {
  async play({ canvasElement }) { await openDropdown(canvasElement, 'Flight to refresh'); },
};
export const Refreshing: Story = {
  parameters: { msw: { handlers: [http.post('/api/refresh', pending)] } },
  play: ({ canvasElement }) => click(canvasElement, 'Refresh'),
};
export const Refreshed: Story = {
  async play({ canvasElement }) {
    await click(canvasElement, 'Refresh');
    await visible(await within(canvasElement).findByText(/^Checked BA178/));
  },
};
export const RefreshFailed: Story = {
  parameters: { msw: { handlers: [http.post('/api/refresh', () => failure('Provider temporarily unavailable.'))] } },
  async play({ canvasElement }) {
    await click(canvasElement, 'Refresh');
    await expect(await within(canvasElement).findByRole('alert')).toHaveTextContent('Provider temporarily unavailable.');
  },
};
export const CoverageAndLicenses: Story = {
  ...RegionalProviders,
  async play({ canvasElement }) {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByText('Coverage and setup'));
    await userEvent.click(canvas.getByText('Licenses'));
    await visible(canvas.getByText('operations@example.test'));
  },
};
export const ConfirmRestore: Story = {
  async play({ canvasElement }) {
    await chooseBackup(canvasElement);
    await visible(await within(canvasElement).findByRole('button', { name: 'Replace logbook' }));
  },
};
export const RestoreFailed: Story = {
  async play({ canvasElement }) {
    await chooseBackup(canvasElement);
    await click(canvasElement, 'Replace logbook');
    await expect(await within(canvasElement).findByRole('alert')).toHaveTextContent('not compatible');
  },
};
export const ExportFailed: Story = {
  parameters: { msw: { handlers: [http.get('/api/backup', () => failure('Failed.'))] } },
  async play({ canvasElement }) {
    await click(canvasElement, 'Export backup');
    await expect(await within(canvasElement).findByRole('alert')).toHaveTextContent('Could not download');
  },
};
export const ConfirmSignOut: Story = { play: ({ canvasElement }) => click(canvasElement, 'Sign out') };
export const SignOutFailed: Story = {
  parameters: { msw: { handlers: [http.post('/api/logout', () => failure('Could not end this session.'))] } },
  async play({ canvasElement }) {
    await click(canvasElement, 'Sign out');
    await visible(await within(canvasElement).findByRole('button', { name: 'Cancel' }));
    await click(canvasElement, 'Sign out');
    await expect(await within(canvasElement).findByRole('alert')).toHaveTextContent('Could not end this session.');
  },
};
