import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempDisposable } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { expect, test as base, type Page } from '@playwright/test';
import { Events, OAuth2Server, type MutableResponse, type MutableToken } from 'oauth2-mock-server';

export const subject = 'TakeOff-owner';

export const test = base.extend<{
  identity: { subject: string };
  issuer: OAuth2Server;
  auth: Record<string, string>;
  legacy: boolean;
  owner: Page;
}>({
  identity: async ({ }, use) => use({ subject }),
  issuer: async ({ identity }, use) => {
    const server = new OAuth2Server();
    await server.issuer.keys.generate('RS256');
    server.service.on(Events.BeforeWellKnownOpenIdConfiguration, ({ body }: MutableResponse) => {
      if (body) body.token_endpoint_auth_methods_supported = ['client_secret_basic'];
    });
    server.service.on(Events.BeforeTokenSigning, ({ payload }: MutableToken) => {
      payload.sub = identity.subject;
      // Different subjects deliberately share these claims.
      payload.email = 'traveler@example.org';
      payload.email_verified = true;
      payload.name = 'Traveler';
    });
    await server.start(0, '127.0.0.1');
    // Chromium's isolated resolver allows loopback IPs but not localhost.
    server.issuer.url = `http://127.0.0.1:${server.address().port}`;
    try {
      await use(server);
    } finally {
      await server.stop();
    }
  },
  auth: [{}, { option: true }],
  legacy: [false, { option: true }],
  baseURL: async ({ auth, issuer, legacy }, use) => {
    await using data = await mkdtempDisposable(join(tmpdir(), 'takeoff-'));
    const env = {
      PATH: process.env.PATH,
      HOST: '127.0.0.1',
      PORT: '0',
      DATA_DIR: data.path,
      OIDC_ISSUER: issuer.issuer.url!,
      OIDC_CLIENT_ID: 'takeoff',
      OIDC_CLIENT_SECRET: randomUUID(),
      TAKEOFF_KEY_SECRET: randomUUID(),
      ...auth,
      TRACKS_ENABLED: 'false',
      DO_NOT_TRACK: '1',
    };
    if (legacy) {
      // Bootstrap the old fingerprint, not a new account or a session.
      execFileSync('bun', ['--no-env-file', '-e', `
        import { Database } from 'bun:sqlite';
        const { DATA_DIR, OWNER_PASSWORD = '', OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET, OIDC_SUB } = process.env;
        const db = new Database(DATA_DIR + '/TakeOff.sqlite', { create: true });
        db.run('CREATE TABLE owner (id INTEGER PRIMARY KEY CHECK (id = 1), password_hash TEXT NOT NULL)');
        const identity = JSON.stringify([OWNER_PASSWORD, OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET, OIDC_SUB]);
        db.run('INSERT INTO owner VALUES (1, ?)', [Bun.password.hashSync(identity)]);
        db.close();
      `], { env });
    }
    const server = spawn('bun', ['--no-env-file', '--no-install', 'server/index.ts'], {
      cwd: new URL('../', import.meta.url),
      stdio: ['ignore', 'pipe', 'inherit'],
      env,
    });
    const closed = once(server, 'close');
    try {
      for await (const line of createInterface({ input: server.stdout })) {
        const address = line.match(/^TakeOff listening on (http:\/\/127\.0\.0\.1:\d+)\/?$/);
        if (address) return await use(address[1]);
      }
      throw new Error('TakeOff exited before reporting its listening address.');
    } finally {
      server.kill();
      await closed;
    }
  },
  // Keep Playwright's page fixture independent of the owner's cookies and offline copy.
  owner: async ({ browser, baseURL, reducedMotion }, use) => {
    const context = await browser.newContext({ baseURL, reducedMotion });
    try {
      const owner = await context.newPage();
      await owner.goto('/');
      await signIn(owner);
      await expect(owner.getByRole('button', { name: /^Synced/ })).toBeVisible();
      await use(owner);
    } finally {
      await context.close();
    }
  },
});

export const openid = (page: Page) => page.getByRole('button', { name: 'Continue with OIDC' });

export async function signIn(page: Page) {
  await expect(openid(page)).toBeEnabled();
  await openid(page).press('Enter');
}

export async function saveHandle(page: Page, handle: string) {
  const field = page.getByRole('textbox', { name: 'Profile handle' });
  await field.fill(handle);
  const saved = page.waitForResponse('**/api/settings');
  await field.press('Enter');
  expect((await saved).status()).toBe(200);
  await expect(field).toBeEnabled();
  await expect(field).toHaveValue(handle.toLowerCase());
}

export const addButton = (page: Page) =>
  page.getByRole('group', { name: 'Flight actions' }).getByRole('button', { name: 'Add flight' });
export const arrival = (page: Page) => page.getByRole('button', { name: /BA304.*Arrived/ });
export const privateNote = 'Booking reference ZY89QP';

export async function addArrival(page: Page) {
  await addButton(page).click();
  const dialog = page.getByRole('dialog', { name: 'Add flight' });
  await dialog.getByRole('textbox', { name: 'Flight number' }).fill('BA304');
  await dialog.getByLabel(/^Departure date/).filter({ visible: true }).fill('2024-03-12');
  for (const [name, code] of [['From', 'LHR'], ['To', 'CDG']]) {
    const airport = dialog.getByRole('combobox', { name, exact: true });
    await airport.fill(code);
    await airport.press('Tab');
  }
  await dialog.getByRole('textbox', { name: 'Notes' }).fill(privateNote);
  await dialog.getByRole('button', { name: 'Add as arrived' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: /^Synced/ })).toBeVisible();
}
