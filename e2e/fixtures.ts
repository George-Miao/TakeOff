import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempDisposable } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { expect, test as base, type Page } from '@playwright/test';

export const test = base.extend<{ password: string; auth: Record<string, string>; owner: Page }>({
  password: async ({ }, use) => use(randomUUID()),
  auth: async ({ password }, use) => use({ OWNER_PASSWORD: password }),
  baseURL: async ({ auth }, use) => {
    await using data = await mkdtempDisposable(join(tmpdir(), 'takeoff-'));
    const server = spawn('bun', ['--no-env-file', '--no-install', 'server/index.ts'], {
      cwd: new URL('../', import.meta.url),
      stdio: ['ignore', 'pipe', 'inherit'],
      env: {
        PATH: process.env.PATH,
        HOST: '127.0.0.1',
        PORT: '0',
        DATA_DIR: data.path,
        ...auth,
        TRACKS_ENABLED: 'false',
        DO_NOT_TRACK: '1',
      },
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
  owner: async ({ browser, baseURL, password, reducedMotion }, use) => {
    const context = await browser.newContext({ baseURL, reducedMotion });
    try {
      const owner = await context.newPage();
      await owner.goto('/');
      await signIn(owner, password);
      await expect(owner.getByRole('button', { name: /^Synced/ })).toBeVisible();
      await use(owner);
    } finally {
      await context.close();
    }
  },
});

export async function signIn(page: Page, password: string) {
  await page.getByLabel('Owner password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

export const addButton = (page: Page) =>
  page.getByRole('group', { name: 'Flight actions' }).getByRole('button', { name: 'Add flight' });
export const arrival = (page: Page) => page.getByRole('button', { name: /BA304.*Arrived/ });
export const privateNote = 'Booking reference ZY89QP';

export async function addArrival(page: Page) {
  await addButton(page).click();
  const dialog = page.getByRole('dialog', { name: 'Add flight' });
  await dialog.getByRole('textbox', { name: 'Flight number' }).fill('BA304');
  await dialog.getByLabel(/^Departure date/).fill('2024-03-12');
  await dialog.getByRole('button', { name: 'Manual' }).click();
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
