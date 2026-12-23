import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { http } from 'msw';
import { alertEvents, defaults } from '@shared/model';
import { paths } from '@shared/navigation';
import { Owner } from '@/pages/Owner';
import { Preferences } from '@/pages/Settings';
import { history } from './fixtures';
import { failure } from './network';
import { narrow, phone, scene, visible } from './scenes';
import { overview, pending, traveler } from './store';
import { scenarios } from './scenarios';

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

const reserved = { ...defaults, handle: 'northbound' };
const FullyShared = scene({ data: { settings: { ...reserved, ...traveler, showTrips: true, showStats: true } } });
const disconnected = {
  provider: 'None', enabled: false, used: 0, limit: 0, china: false, chinaCalls: 0, japan: false,
} as const;

const RegionalProviders = scene({
  data: {
    contact: 'operations@example.test',
    sources: { ...overview.sources, providers: {
      ...overview.sources.providers,
      AeroDataBox: { limit: 200, used: 30, affected: 0 },
    } },
    usage: { provider: 'AeroDataBox', enabled: true, used: 30, limit: 200, china: true, chinaCalls: 14, japan: true },
  }
});

const examples = {
  Private: {},
  OnPhone: { globals: phone },
  Publish: {
    async play({ canvasElement }) {
      const canvas = within(canvasElement);
      await userEvent.type(await canvas.findByRole('textbox', { name: 'Profile handle' }), 'northbound{Enter}');
      await canvas.findByText('/profile/northbound');
      await toggleTrips(canvasElement);
      await expect(await canvas.findByRole('link', { name: 'Preview' })).toHaveAttribute('href', '/profile/northbound');
    },
  },
  PrivateWithHandle: scene({ data: { settings: reserved } }),
  SharingTrips: scene({ data: { settings: { ...reserved, showTrips: true } } }),
  SharingStatistics: {
    ...scene({ data: { settings: { ...reserved, showStats: true } } }),
    async play({ canvasElement }) {
      const canvas = within(canvasElement);
      await visible(await canvas.findByRole('switch', { name: /Show statistics.*monthly activity/i }));
      await expect(canvas.getByRole('link', { name: 'Public logbook' })).toHaveAttribute('href', '/profile/northbound/logbook');
    },
  },
  FullyShared,
  ProfileOnPhone: { ...FullyShared, globals: phone },
  CopiedProfile: {
    ...FullyShared,
    async play({ canvasElement }) {
      await click(canvasElement, 'Copy link');
      await visible(await within(canvasElement).findByRole('button', { name: 'Copied' }));
    },
  },
  Saving: {
    parameters: { session: { data: { settings: reserved } }, msw: { handlers: [http.post('/api/settings', pending)] } },
    play: ({ canvasElement }) => toggleTrips(canvasElement),
  },
  SaveFailed: {
    parameters: { session: { data: { settings: reserved } },
      msw: { handlers: [http.post('/api/settings', () => failure('Could not save sharing preferences.'))] } },
    async play({ canvasElement }) {
      await toggleTrips(canvasElement);
      await expect(await within(canvasElement).findByRole('alert')).toHaveTextContent('Could not save sharing preferences.');
    },
  },
  McpUnissued: {
    async play({ canvasElement }) {
      await visible(await within(canvasElement).findByRole('button', { name: 'Generate token' }));
    },
  },
  McpGenerated: {
    globals: narrow,
    async play({ canvasElement }) {
      await click(canvasElement, 'Generate token');
      await visible(await within(canvasElement).findByRole('textbox', { name: 'Bearer token' }));
    },
  },
  McpIssued: {
    async play({ canvasElement }) {
      await click(canvasElement, 'Generate token');
      await click(canvasElement, 'Dismiss token');
      await visible(await within(canvasElement).findByRole('button', { name: 'Rotate token' }));
    },
  },
  McpUnavailable: {
    parameters: { msw: { handlers: [http.get('/api/mcp/token', () => failure('Could not check MCP access.'))] } },
    async play({ canvasElement }) {
      await visible(await within(canvasElement).findByRole('button', { name: 'Retry' }));
    },
  },
  Offline: scene({ online: false }),
  UnsyncedEdits: scene({ pending: 3 }),
  OfflineStorageUnavailable: scene({ worker: false }),
  AllAlerts: scene({ push: 'subscribed', data: { settings: { ...defaults, events: [...alertEvents], delayMinutes: 5 } } }),
  NoAlerts: scene({ data: { settings: { ...defaults, events: [] } } }),
  PushNotConfigured: scene({ data: { health: { alerts: false, publicKey: '', message: 'Flight alerts are disabled.' } } }),
  PushUnavailable: scene({ push: 'unavailable' }),
  ReadPermissionsFailed: scene({ push: 'error' }),
  PermissionDenied: {
    ...scene({ push: 'denied' }),
    async play({ canvasElement }) {
      await click(canvasElement, 'Enable on this device');
      await expect(await within(canvasElement).findByRole('alert')).toHaveTextContent('Allow notifications');
    },
  },
  SubscriptionFailed: {
    parameters: { msw: { handlers: [http.post('/api/push', () => failure('Could not register this device.'))] } },
    async play({ canvasElement }) {
      await click(canvasElement, 'Enable on this device');
      await expect(await within(canvasElement).findByRole('alert')).toHaveTextContent('Could not register this device.');
    },
  },
  RegionalProviders,
  StatusChecks: {
    ...scene({ data: {
      settings: { ...defaults, checkFrequency: 'low' },
      usage: { ...overview.usage, limit: 1000, used: 0 },
      sources: { ...overview.sources, providers: {
        ...overview.sources.providers,
        FlightAware: { limit: 1000, used: 0, affected: 0 },
      } },
    } }),
    async play({ canvasElement }) {
      const sources = await within(canvasElement).findByRole('region', { name: 'Sources' });
      await visible(within(sources).getByRole('radiogroup', { name: 'Status check frequency' }));
    },
  },
  NoProviderKeys: scene({ data: { usage: disconnected } }),
  NoKeyStorage: scene({ data: { usage: disconnected, sources: { ...overview.sources, writable: false } } }),
  AllowanceExhausted: scene({ data: {
    usage: { ...overview.usage, used: overview.usage.limit },
    sources: { ...overview.sources, providers: {
      ...overview.sources.providers,
      FlightAware: { ...overview.sources.providers.FlightAware, used: overview.usage.limit },
    } },
  } }),
  CoverageAndLicenses: {
    ...RegionalProviders,
    async play({ canvasElement }) {
      const canvas = within(canvasElement);
      await userEvent.click(await canvas.findByText('Usage, keys and coverage'));
      await userEvent.click(canvas.getByText('Licenses'));
      await visible(canvas.getByText('operations@example.test'));
    },
  },
  ConfirmRestore: {
    async play({ canvasElement }) {
      await chooseBackup(canvasElement);
      await visible(await within(canvasElement).findByRole('button', { name: 'Replace logbook' }));
    },
  },
  RestoreFailed: {
    async play({ canvasElement }) {
      await chooseBackup(canvasElement);
      await click(canvasElement, 'Replace logbook');
      await expect(await within(canvasElement).findByRole('alert')).toHaveTextContent('not compatible');
    },
  },
  ExportFailed: {
    parameters: { msw: { handlers: [http.get('/api/backup', () => failure('Could not download the latest backup.'))] } },
    async play({ canvasElement }) {
      await click(canvasElement, 'Export backup');
      await expect(await within(canvasElement).findByRole('alert')).toHaveTextContent('Could not download');
    },
  },
  ConfirmSignOut: { play: ({ canvasElement }) => click(canvasElement, 'Sign out') },
  SignOutFailed: {
    parameters: { msw: { handlers: [http.post('/api/logout', () => failure('Could not end this session.'))] } },
    async play({ canvasElement }) {
      await click(canvasElement, 'Sign out');
      await visible(await within(canvasElement).findByRole('button', { name: 'Cancel' }));
      await click(canvasElement, 'Sign out');
      await expect(await within(canvasElement).findByRole('alert')).toHaveTextContent('Could not end this session.');
    },
  },
} satisfies Record<string, Story>;

export const Playground = { name: 'Settings', ...scenarios(examples) };
