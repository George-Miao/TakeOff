import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { Events, OAuth2Server, type MutableRedirectUri, type MutableResponse, type MutableToken } from 'oauth2-mock-server';
import { signIn, test as base } from './fixtures';

const subject = 'TakeOff-owner';
const test = base.extend<{ issuer: OAuth2Server; withPassword: boolean }>({
  withPassword: [false, { option: true }],
  issuer: async ({ }, use) => {
    const server = new OAuth2Server();
    await server.issuer.keys.generate('RS256');
    server.service.on(Events.BeforeWellKnownOpenIdConfiguration, ({ body }: MutableResponse) => {
      if (body) body.token_endpoint_auth_methods_supported = ['client_secret_basic'];
    });
    server.service.on(Events.BeforeTokenSigning, ({ payload }: MutableToken) => { payload.sub = subject; });
    await server.start(0, '127.0.0.1');
    // The provider defaults to localhost, which the isolated browser cannot resolve.
    server.issuer.url = `http://127.0.0.1:${server.address().port}`;
    try {
      await use(server);
    } finally {
      await server.stop();
    }
  },
  auth: async ({ issuer, password, withPassword }, use) => {
    await use({
      OWNER_PASSWORD: withPassword ? password : '',
      OIDC_ISSUER: issuer.issuer.url!,
      OIDC_CLIENT_ID: 'takeoff',
      OIDC_CLIENT_SECRET: randomUUID(),
      OIDC_SUB: subject,
    });
  },
});

const openid = (page: Page) => page.getByRole('button', { name: 'Continue with OIDC' });

async function signOut(page: Page) {
  const signOut = page.getByRole('button', { name: 'Sign out', exact: true });
  await signOut.click();
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible();
  await signOut.click();
  await expect(openid(page)).toBeVisible();
  expect((await page.request.get('/api/overview')).status()).toBe(401);
}

test('OIDC alone signs in at the requested page, works offline and signs out locally', async ({ page }) => {
  await page.goto('/settings');
  await expect(openid(page)).toBeVisible();
  await expect(page.getByLabel('Owner password')).toHaveCount(0);
  expect((await page.request.post('/api/login', { data: { password: '' } })).status()).toBe(403);
  await openid(page).press('Enter');
  await expect(page.getByRole('button', { name: /^Synced/ })).toBeVisible();
  await expect(page).toHaveURL(/\/settings$/);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.context().setOffline(true);
  await page.reload();
  await expect(page.getByRole('button', { name: /^Offline/ })).toBeVisible();
  await page.context().setOffline(false);
  await expect(page.getByRole('button', { name: /^Synced/ })).toBeVisible();
  await signOut(page);
});

test.describe('both login methods', () => {
  test.use({ withPassword: true });

  test('password login remains available when discovery is down', async ({ page, password, issuer }) => {
    issuer.service.once(Events.BeforeWellKnownOpenIdConfiguration, (res: MutableResponse) => { res.statusCode = 503; });
    await page.goto('/logbook');
    await openid(page).click();
    await expect(page.getByRole('alert')).toContainText('OpenID Connect is unavailable');
    await signIn(page, password);
    await expect(page.getByRole('region', { name: 'Flight map and totals' })).toBeVisible();
  });

  test('a different subject is refused but either owner credential opens the logbook', async ({ page, password, issuer }) => {
    const other = ({ payload }: MutableToken) => { payload.sub = subject.toLowerCase(); };
    issuer.service.on(Events.BeforeTokenSigning, other);
    await page.goto('/settings');
    await expect(page.getByLabel('Owner password')).toBeVisible();
    await openid(page).click();
    await expect(page.getByRole('alert')).toContainText('OpenID Connect sign-in failed');
    expect((await page.request.get('/api/overview')).status()).toBe(401);
    await signIn(page, password);
    await expect(page.getByRole('button', { name: /^Synced/ })).toBeVisible();
    await signOut(page);
    issuer.service.off(Events.BeforeTokenSigning, other);
    await openid(page).click();
    await expect(page.getByRole('button', { name: /^Synced/ })).toBeVisible();
    await expect(page).toHaveURL(/\/settings$/);
  });
});

test('a rejected authorization response cannot start an owner session', async ({ request, issuer, baseURL }) => {
  expect(await (await request.get('/api/login')).json()).toEqual({ password: false, oidc: true });
  for (const invalid of ['state', 'nonce', 'aud', 'iss', 'exp', 'signature']) {
    if (invalid === 'state') {
      issuer.service.once(Events.BeforeAuthorizeRedirect, ({ url }: MutableRedirectUri) => url.searchParams.set('state', 'mismatch'));
    }
    if (invalid === 'signature') {
      issuer.service.once(Events.BeforeResponse, ({ body }: MutableResponse) => {
        if (body) body.id_token = String(body.id_token).replace(/\.[^.]+$/, '.AAAA');
      });
    }
    const changeClaim = ({ payload }: MutableToken) => {
      if (invalid === 'exp') payload.exp = 1;
      if (['nonce', 'aud', 'iss'].includes(invalid)) payload[invalid] = 'mismatch';
    };
    issuer.service.on(Events.BeforeTokenSigning, changeClaim);
    const start = await request.post('/api/oidc/start', { data: { returnTo: '//other.invalid/settings' } });
    const { url } = await start.json();
    const authorization = await request.get(url, { maxRedirects: 0 });
    const response = await request.get(authorization.headers().location, { maxRedirects: 0 });
    issuer.service.off(Events.BeforeTokenSigning, changeClaim);
    expect(response.headers().location, invalid).toBe(`${baseURL}/flights?oidc=error`);
    expect((await request.get('/api/overview')).status(), invalid).toBe(401);
  }
});
