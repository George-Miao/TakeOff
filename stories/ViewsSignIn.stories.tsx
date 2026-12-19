import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { http, HttpResponse } from 'msw';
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

function methods(password: boolean, oidc: boolean): Story {
  return { parameters: { msw: { handlers: [http.get('/api/login', () => HttpResponse.json({ password, oidc }))] } } };
}

async function submit(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  await userEvent.type(await canvas.findByLabelText('Owner password'), 'demo');
  await userEvent.click(canvas.getByRole('button', { name: 'Sign in' }));
}

async function startOidc(canvasElement: HTMLElement) {
  await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Continue with OIDC' }));
}

const OpenIdOnly = methods(false, true);

const examples = {
  PasswordAndOpenId: {},
  PasswordOnly: methods(true, false),
  OpenIdOnly,
  OnPhone: { globals: phone },
  UnencryptedConnection: scene({ secure: false }),
  OpenIdOnSmallPhone: { ...OpenIdOnly, globals: narrow },
  DiscoveringMethods: { parameters: { msw: { handlers: [http.get('/api/login', pending)] } } },
  CannotConnect: {
    parameters: { msw: { handlers: [http.get('/api/login', () => failure('Connection failed.'))] } },
    async play({ canvasElement }) {
      await visible(await within(canvasElement).findByRole('button', { name: 'Retry' }));
    },
  },
  SigningIn: {
    parameters: { msw: { handlers: [http.post('/api/login', pending)] } },
    play: ({ canvasElement }) => submit(canvasElement),
  },
  IncorrectPassword: {
    parameters: { msw: { handlers: [http.post('/api/login', () => failure('Incorrect password.', 401))] } },
    async play({ canvasElement }) {
      await submit(canvasElement);
      await expect(await within(canvasElement).findByRole('alert')).toHaveTextContent('Incorrect password.');
    },
  },
  SignedIn: {
    async play({ canvasElement }) {
      await submit(canvasElement);
      await visible(await within(canvasElement).findByRole('heading', { name: 'Next trip' }));
    },
  },
  ConnectingToIdentityProvider: {
    parameters: { msw: { handlers: [http.post('/api/oidc/start', pending)] } },
    play: ({ canvasElement }) => startOidc(canvasElement),
  },
  UnreachableIdentityProvider: {
    async play({ canvasElement }) {
      await startOidc(canvasElement);
      await expect(await within(canvasElement).findByRole('alert')).toHaveTextContent('Cannot reach the identity provider.');
    },
  },
  OpenIdReturned: scene({}, `${paths.logbook}?oidc=success`),
  OpenIdRejected: scene({}, `${paths.flights}?oidc=error`),
  OpenIdLogbookUnavailable: scene({ sync: 'failed' }, `${paths.flights}?oidc=success`),
  StorageBlocked: scene({ device: 'blocked' }),
  ExpiredSession: {
    parameters: { session: { device: 'saved' }, msw: { handlers: [http.get('/api/overview', () => failure('Session expired.', 401))] } },
    async play({ canvasElement }) {
      await expect(await within(canvasElement).findByRole('alert')).toHaveTextContent('Sign in again to sync');
    },
  },
} satisfies Record<string, Story>;

export const Playground = { name: 'Sign in', ...scenarios(examples) };
