import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { Events, type MutableRedirectUri, type MutableResponse, type MutableToken } from 'oauth2-mock-server';
import { openid, signIn, subject, test } from './fixtures';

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
  await signIn(page);
  await expect(page.getByRole('button', { name: /^Synced/ })).toBeVisible();
  await expect(page).toHaveURL(/\/settings$/);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.context().setOffline(true);
  await page.reload();
  await expect(page.getByRole('button', { name: /^Offline/ })).toBeVisible();
  await page.context().setOffline(false);
  await expect(page.getByRole('button', { name: /^Synced/ })).toBeVisible();
  await signOut(page);
  await page.context().setOffline(true);
  await page.reload();
  await expect(openid(page)).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
});

test.describe('restricted admission', () => {
  const password = randomUUID();
  test.use({ auth: { OWNER_PASSWORD: password, OIDC_SUB: subject } });

  test('an old password cannot bypass an unavailable issuer', async ({ page, issuer }) => {
    issuer.service.once(Events.BeforeWellKnownOpenIdConfiguration, (res: MutableResponse) => { res.statusCode = 503; });
    await page.goto('/logbook');
    await signIn(page);
    await expect(page.getByRole('alert')).toContainText('OpenID Connect is unavailable');
    await expect(page.getByLabel('Owner password')).toHaveCount(0);
    expect((await page.request.get('/api/login')).status()).toBe(404);
    expect((await page.request.post('/api/login', { data: { password } })).status()).toBe(404);
    expect((await page.request.get('/api/overview')).status()).toBe(401);
    await signIn(page);
    await expect(page.getByRole('region', { name: 'Flight map and totals' })).toBeVisible();
  });

  test('admission requires an exact subject even with a matching email', async ({ page, identity }) => {
    identity.subject = subject.toLowerCase();
    await page.goto('/settings');
    await signIn(page);
    await expect(page.getByRole('alert')).toContainText('OpenID Connect sign-in failed');
    expect((await page.request.get('/api/overview')).status()).toBe(401);
    identity.subject = subject;
    await signIn(page);
    await expect(page.getByRole('button', { name: /^Synced/ })).toBeVisible();
    await expect(page).toHaveURL(/\/settings$/);
    await signOut(page);
  });
});

test('a rejected authorization response cannot start an owner session', async ({ request, issuer, baseURL }) => {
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
