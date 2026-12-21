import { expect, type Page, type Worker } from '@playwright/test';
import { addArrival, arrival, openid, privateNote, signIn, subject, test } from './fixtures';

async function backup(page: Page) {
  const response = await page.request.get('/api/backup');
  expect(response.status()).toBe(200);
  return (await response.json()).flights;
}

async function account(page: Page): Promise<string> {
  const response = await page.request.get('/api/overview');
  expect(response.status()).toBe(200);
  const { account } = await response.json();
  expect(account).toBeTruthy();
  return account;
}

// Deliver at the browser's PushEvent boundary: the isolated browser cannot
// contact a push service. Let the installed worker show a real notification.
async function deliver(worker: Worker, account: string, flightId: string) {
  await worker.evaluate(async (payload) => {
    const work: Promise<unknown>[] = [];
    dispatchEvent(Object.assign(new Event('push'), {
      data: { json: () => payload },
      waitUntil: (task: Promise<unknown>) => work.push(task),
    }));
    await Promise.all(work);
  }, { account, flightId, tag: `flight-${account}-${flightId}`, title: 'TakeOff', body: 'Flight updated' });
}

async function notifications(page: Page) {
  return page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    return (await registration.getNotifications()).map((notification) => notification.data);
  });
}

test('switching accounts on one device isolates offline edits, snapshots and notification clicks', async ({
  owner, identity,
}) => {
  const context = owner.context();
  const synced = owner.getByRole('button', { name: /^Synced/ });
  const first = await account(owner);
  await addArrival(owner);
  const [{ id }] = await backup(owner);
  await owner.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.grantPermissions(['notifications'], { origin: new URL(owner.url()).origin });
  const worker = context.serviceWorkers().find((worker) => new URL(worker.url()).pathname === '/sw.js')!;
  await deliver(worker, first, id);
  await expect.poll(() => notifications(owner)).toEqual([{ account: first, flightId: id }]);
  // Keep the actual notification for a click already in flight when the account changes.
  const notification = await worker.evaluateHandle(async () => {
    const registration: ServiceWorkerRegistration = Reflect.get(globalThis, 'registration');
    return (await registration.getNotifications())[0];
  });

  await owner.getByRole('link', { name: 'Logbook' }).click();
  await context.setOffline(true);
  await arrival(owner).click();
  await owner.getByRole('button', { name: 'Edit flight' }).click();
  const pending = 'Seat change waiting for the first traveler';
  await owner.getByRole('textbox', { name: 'Notes' }).fill(pending);
  await owner.getByRole('button', { name: 'Save changes' }).click();
  const details = owner.getByRole('region', { name: 'Flight details' });
  await expect(details).toContainText(pending);
  await owner.reload();
  await expect(details).toContainText(pending);
  await expect(owner.getByRole('button', { name: /^Offline \(1\)/ })).toBeVisible();

  const uploads: string[] = [];
  owner.on('request', (request) => {
    if (request.url().endsWith('/api/sync') && request.postData()?.includes(pending)) {
      uploads.push(request.headers()['x-takeoff-account']);
    }
  });
  // Expire the session, rather than explicitly signing out and clearing the outbox.
  await context.clearCookies();
  await context.setOffline(false);
  await expect(openid(owner)).toBeVisible();
  await expect(details).toBeHidden();
  identity.subject = 'another-traveler';
  await signIn(owner);
  await expect(synced).toBeVisible();
  const second = await account(owner);
  expect(second).not.toBe(first);
  await expect(owner).toHaveURL('/flights');
  await expect(details).toBeHidden();
  await expect(owner.getByText(pending)).toHaveCount(0);
  expect(await backup(owner)).toEqual([]);
  await owner.getByRole('link', { name: 'Logbook' }).click();
  await expect(owner).toHaveURL('/logbook');
  await expect(arrival(owner)).toHaveCount(0);
  await expect.poll(() => notifications(owner)).toEqual([]);
  await deliver(worker, first, id);
  expect(await notifications(owner)).toEqual([]);
  await worker.evaluate(async (notification) => {
    const work: Promise<unknown>[] = [];
    dispatchEvent(Object.assign(new Event('notificationclick'), {
      notification,
      waitUntil: (task: Promise<unknown>) => work.push(task),
    }));
    await Promise.all(work);
  }, notification);
  await notification.dispose();
  await expect(owner).toHaveURL('/logbook');
  expect(context.pages()).toHaveLength(1);

  // Even identical flight numbers and dates belong to separate logbooks.
  await addArrival(owner);
  const otherFlights = await backup(owner);
  expect(otherFlights).toMatchObject([{ number: 'BA304', notes: privateNote }]);
  expect(otherFlights[0].id).not.toBe(id);
  await context.setOffline(true);
  await owner.reload();
  await arrival(owner).click();
  await expect(details).toContainText(privateNote);
  await expect(details).not.toContainText(pending);
  await owner.keyboard.press('Escape');
  await expect(owner).toHaveURL('/logbook');
  await context.clearCookies();
  await context.setOffline(false);
  await expect(openid(owner)).toBeVisible();
  expect(uploads).toEqual([]);

  identity.subject = subject;
  await signIn(owner);
  await expect(synced).toBeVisible();
  await arrival(owner).click();
  await expect(details).toContainText(pending);
  expect(await backup(owner)).toMatchObject([{ id, notes: pending }]);
  expect(uploads).toEqual([first]);
});

// Version 1 persisted the overview separately from its unscoped flight outbox.
// Create both before the first launch of the upgraded browser application.
async function openLegacyDevice(page: Page) {
  await page.goto('/mark.svg');
  await page.evaluate(async (notes) => {
    function seed(name: string, upgrade: (db: IDBDatabase) => void) {
      const { promise, resolve, reject } = Promise.withResolvers<void>();
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => upgrade(request.result);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        request.result.close();
        resolve();
      };
      return promise;
    }
    await seed('take-off-device', (db) => {
      db.createObjectStore('state').put({
        name: 'Original owner', reports: {}, tracks: {}, health: { publicKey: '', alerts: false },
        settings: { showTrips: false, showStats: false, events: [], delayMinutes: 15, checkFrequency: 'mid' },
        usage: { provider: 'AeroDataBox', enabled: false, used: 0, limit: 400, china: false, chinaCalls: 0, japan: false },
      }, 'overview');
    });
    await seed('take-off-flights', (db) => {
      db.createObjectStore('meta').put({
        id: crypto.randomUUID(), cursor: 0, sequence: 0, revision: 1, more: false,
      }, 'device');
      const flights = db.createObjectStore('flights', { keyPath: 'id' });
      flights.createIndex('state', 'state');
      const id = crypto.randomUUID();
      flights.put({
        id, state: 'queued',
        mine: { id, notes, number: 'BA304', date: '2024-03-12', from: 'LHR', to: 'CDG', source: 'manual', outcome: 'flown' },
      });
    });
    await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
  }, privateNote);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.context().setOffline(true);
  await page.goto('/logbook');
  await expect(openid(page)).toBeVisible();
  await expect(arrival(page)).toHaveCount(0);
  await page.context().setOffline(false);
  await signIn(page);
  await expect(page.getByRole('button', { name: /^Synced/ })).toBeVisible();
}

test('a first login cannot see or upload unclaimed legacy browser edits', async ({ page }) => {
  const writes: string[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/api/sync') && request.postDataJSON().batch) writes.push(request.postData()!);
  });
  await openLegacyDevice(page);
  await expect(arrival(page)).toHaveCount(0);
  expect(await backup(page)).toEqual([]);
  expect(writes).toEqual([]);
});

test.describe('verified legacy installation', () => {
  test.use({ legacy: true, auth: { OIDC_SUB: subject } });

  test('the verified owner recovers a queued addition once, only after online sign-in', async ({ page }) => {
    await openLegacyDevice(page);
    await arrival(page).click();
    await expect(page.getByRole('region', { name: 'Flight details' })).toContainText(privateNote);
    const saved = await backup(page);
    expect(saved).toMatchObject([{ number: 'BA304', notes: privateNote }]);
    await page.reload();
    await expect(page.getByRole('button', { name: /^Synced/ })).toBeVisible();
    expect(await backup(page)).toEqual(saved);
  });
});
