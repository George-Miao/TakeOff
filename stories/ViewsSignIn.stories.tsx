import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { http } from 'msw';
import { paths } from '@shared/navigation';
import { Owner } from '@/pages/Owner';
import { SignIn } from '@/pages/SignIn';
import { failure } from './network';
import { narrow, phone, scene, visible } from './scenes';
import { pending } from './store';
import { scenarios } from './scenarios';

const meta = {
  title: 'Views/Sign in', component: Owner, subcomponents: { SignIn },
  parameters: { session: { device: 'signed-out' } },
} satisfies Meta<typeof Owner>;
export default meta;
type Story = StoryObj<typeof meta>;

async function startOidc(canvasElement: HTMLElement) {
  await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Continue with OIDC' }));
}

const examples = {
  OpenIdOnly: {
    async play({ canvasElement }) {
      await visible(await within(canvasElement).findByRole('button', { name: 'Continue with OIDC' }));
    },
  },
  OnPhone: { globals: phone },
  OpenIdOnSmallPhone: { globals: narrow },
  UnencryptedConnection: scene({ secure: false }),
  Offline: scene({ online: false }),
  ConnectingToIdentityProvider: {
    parameters: { msw: { handlers: [http.post('/api/oidc/start', pending)] } },
    async play({ canvasElement }) {
      await startOidc(canvasElement);
      await expect(await within(canvasElement).findByRole('button', { name: 'Connecting...' })).toBeDisabled();
    },
  },
  UnreachableIdentityProvider: {
    async play({ canvasElement }) {
      await startOidc(canvasElement);
      await expect(await within(canvasElement).findByRole('alert')).toHaveTextContent('Cannot reach the identity provider.');
    },
  },
  OpenIdReturned: {
    ...scene({ device: 'saved' }, `${paths.logbook}?oidc=success`),
    async play({ canvasElement }) {
      await visible(await within(canvasElement).findByRole('region', { name: 'Logbook entries' }));
    },
  },
  OpenIdRejected: scene({}, `${paths.flights}?oidc=error`),
  OpenIdLogbookUnavailable: scene({ device: 'saved', sync: 'failed' }, `${paths.flights}?oidc=success`),
  StorageBlocked: scene({ device: 'blocked' }),
  ExpiredSession: {
    parameters: { session: { device: 'saved' }, msw: { handlers: [http.get('/api/overview', () => failure('Session expired.', 401))] } },
    async play({ canvasElement }) {
      await expect(await within(canvasElement).findByRole('alert')).toHaveTextContent('Sign in again to sync');
    },
  },
} satisfies Record<string, Story>;

export const Playground = { name: 'Sign in', ...scenarios(examples) };
