import { expect, type Locator, type Page } from '@playwright/test';
import { addArrival, arrival, privateNote, saveHandle, signIn, test } from './fixtures';

async function expectMobileBadge(page: Page, identity: Locator) {
  await expect(identity).toBeInViewport({ ratio: 1 });
  const badge = (await identity.boundingBox())!;
  const expand = (await page.getByRole('button', { name: 'Expand globe' }).boundingBox())!;
  expect(badge.x).toBeGreaterThan(0);
  expect(badge.x + badge.width).toBeCloseTo(expand.x + expand.width, 0);
  expect(badge.y + badge.height).toBeLessThan(expand.y);
}

async function expectMobileProfile(page: Page) {
  const link = page.getByRole('main').getByRole('link', { name: /Public profile/ });
  await expect(link).toHaveAttribute('href', '/profile/morgan');
  await expectMobileBadge(page, link);
  await link.click({ trial: true });
  return link;
}

test('share a completed trip independently and revoke it from the same detail', async ({ owner, page }) => {
  await addArrival(owner);
  await owner.setViewportSize({ width: 320, height: 690 });
  await owner.getByRole('link', { name: 'Settings' }).click();
  await owner.getByLabel('Display name').fill('Morgan Lee');
  await owner.getByLabel('Upload avatar').setInputFiles('public/preview.png');
  await expect(owner.getByAltText('Avatar preview')).toBeVisible();
  const save = owner.getByRole('button', { name: 'Save', exact: true });
  await save.click();
  await expect(save).toBeHidden();
  await owner.getByRole('link', { name: 'Logbook' }).click();
  await arrival(owner).click();
  const trigger = owner.getByRole('button', { name: 'Share trip' });
  await trigger.click();
  const dialog = owner.getByRole('dialog', { name: 'Share trip' });
  await dialog.getByRole('button', { name: 'Create link' }).click();
  const link = dialog.getByRole('textbox', { name: 'Trip link' });
  await expect(link).toBeVisible();
  const url = await link.inputValue();
  expect(new URL(url).origin).toBe(new URL(owner.url()).origin);
  expect(new URL(url).pathname).toMatch(/^\/trip\/20240312-LHR-CDG-[A-Za-z0-9_-]{8}$/);
  await expect(dialog.getByRole('link', { name: 'Preview' })).toHaveAttribute('href', url);
  await owner.keyboard.press('Escape');
  await expect(trigger).toBeFocused();

  const response = page.waitForResponse('**/api/trip');
  const document = await page.goto(url);
  expect(document?.headers()['cache-control']).toContain('no-store');
  expect(document?.headers()['referrer-policy']).toBe('no-referrer');
  const itinerary = await response;
  expect(itinerary.headers()['cache-control']).toContain('no-store');
  expect(await itinerary.text()).not.toContain(privateNote);
  await expect(page.getByRole('article')).toContainText('LHR');
  await expect(page.getByRole('article')).toContainText('CDG');
  await expect(page.getByRole('main')).not.toContainText('BA304');
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Edit|Share trip|Add flight/ })).toHaveCount(0);
  const traveler = page.getByRole('region', { name: 'Route map' }).getByText('Morgan Lee', { exact: true });
  await expect(traveler).toBeVisible();
  await expect(traveler.locator('..').locator('img')).toBeVisible();
  await expect(page.locator('a[href^="/profile"]')).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 690 });
  const badge = page.getByRole('main').getByText('Morgan Lee', { exact: true }).locator('..');
  await expectMobileBadge(page, badge);
  await expect(badge).toHaveText('Morgan Lee');
  await expect(page.getByRole('link', { name: /Morgan Lee/ })).toHaveCount(0);
  await trigger.click();
  await expect(link).toHaveValue(url);
  await dialog.getByRole('button', { name: 'Revoke link' }).click();
  await expect(dialog.getByRole('button', { name: 'Create link' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Trip link unavailable');
  await expect(page.getByRole('status')).toContainText('Ask the traveler to send you a new link.');
  await expect(page.getByRole('article')).toHaveCount(0);
  await expect(page.getByText('Shared trip')).toHaveCount(0);
  await expect(page.getByText('Morgan Lee')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Create link' }).click();
  await expect(link).toHaveValue(/\/trip\/20240312-LHR-CDG-2-[A-Za-z0-9_-]{8}$/);
  await page.goto(await link.inputValue());
  await expect(page.getByRole('article')).toContainText('CDG');
  await page.goto(url);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Trip link unavailable');
});

test('a shared profile supports a name and avatar independently across reloads and both tabs', async ({ owner, page }) => {
  await owner.goto('/settings');
  const name = owner.getByLabel('Display name');
  const save = owner.getByRole('button', { name: 'Save', exact: true });
  const saveDetails = async () => {
    await save.click();
    await expect(save).toBeHidden();
  };
  await owner.getByLabel('Upload avatar').setInputFiles({
    name: 'invalid.png', mimeType: 'image/png', buffer: Buffer.from('not an image'),
  });
  await expect(owner.getByRole('alert')).toContainText('Could not read');
  await owner.getByLabel('Upload avatar').setInputFiles('public/logbook.jpg');
  await saveDetails();
  await owner.reload();
  const preview = owner.getByAltText('Avatar preview');
  await expect(preview).toBeVisible();
  const first = await preview.getAttribute('src');
  await owner.getByLabel('Replace avatar').setInputFiles('public/flights.jpg');
  await saveDetails();
  await expect(preview).not.toHaveAttribute('src', first!);
  await saveHandle(owner, 'morgan');
  for (const label of [/Show trips/, /Show statistics/]) {
    const toggle = owner.getByRole('switch', { name: label });
    await toggle.click();
    await expect(toggle).toBeChecked();
  }

  await page.goto('/profile/morgan');
  const identity = page.getByRole('link', { name: /Public profile/ });
  await expect(identity).toHaveText('');
  await expect(identity.locator('img')).toHaveAttribute('src', (await preview.getAttribute('src'))!);
  await owner.getByRole('button', { name: 'Remove avatar' }).click();
  const longName = 'Morgan Lee with a very long display name';
  await name.fill(longName);
  await saveDetails();
  await page.setViewportSize({ width: 320, height: 690 });
  await page.reload();
  await expect(await expectMobileProfile(page)).toHaveText(longName);
  await expect(identity.locator('img')).toHaveCount(0);
  await page.getByRole('link', { name: 'Logbook' }).click();
  await expect(page.getByRole('region', { name: 'Flight statistics' })).toBeVisible();
  await (await expectMobileProfile(page)).click();
  await expect(page).toHaveURL('/profile/morgan');

  await name.fill('');
  await saveDetails();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Flights', level: 1 })).toBeAttached();
  await expect(identity).toHaveCount(0);
});

test('a visitor sees only shared statistics and loses access on revocation', async ({ owner, page }) => {
  await addArrival(owner);
  await owner.getByRole('link', { name: 'Settings' }).click();
  const sharing = owner.getByRole('switch', { name: /^Show statistics/ });
  await expect(sharing).not.toBeChecked();
  await expect(sharing).toBeDisabled();
  await page.goto('/profile/morgan');
  const privatePage = page.getByRole('heading', { level: 1, name: 'Private profile' });
  await expect(privatePage).toBeVisible();
  await expect(page.getByRole('navigation')).toHaveCount(0);

  await expect(owner.getByRole('textbox', { name: 'Profile handle' })).toHaveValue('');
  await saveHandle(owner, 'morgan');
  await sharing.click();
  await expect(sharing).toBeChecked();
  const response = page.waitForResponse('**/api/profile/morgan');
  const document = await page.reload();
  const profile = await response;
  expect(document?.headers()['cache-control']).toContain('no-store');
  expect(profile.headers()['cache-control']).toContain('no-store');
  const payload = await profile.text();
  expect(payload).not.toContain(privateNote);
  expect(payload).not.toContain('BA304');
  const statistics = page.getByRole('region', { name: 'Flight statistics' });
  await expect(statistics).toContainText('LHR');
  await expect(statistics.getByRole('button', { name: 'Mar 2024: 1 flight' })).toBeVisible();
  await expect(statistics.getByRole('region', { name: 'Personal records' })).toContainText('Longest flight');
  await expect(statistics.getByRole('button', { name: /Longest flight/ })).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: 'Flights' })).toHaveCount(0);

  await sharing.click();
  await expect(sharing).not.toBeChecked();
  await page.reload();
  await expect(privatePage).toBeVisible();
  await expect(statistics).toBeHidden();
  await owner.reload();
  await expect(owner.getByRole('textbox', { name: 'Profile handle' })).toHaveValue('morgan');
});

test('renaming a profile retires the previous URL without releasing it to another account', async ({
  owner, page, identity,
}) => {
  await owner.goto('/settings');
  await saveHandle(owner, 'Morgan');
  const trips = owner.getByRole('switch', { name: /^Show trips/ });
  await trips.click();
  await expect(trips).toBeChecked();
  const preview = owner.getByRole('link', { name: 'Preview' });
  await expect(preview).toHaveAttribute('href', '/profile/morgan');
  await page.goto('/profile/morgan');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Flights');
  await saveHandle(owner, 'morgan-lee');
  await expect(preview).toHaveAttribute('href', '/profile/morgan-lee');
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Private profile');
  await page.goto('/profile/morgan-lee');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Flights');
  await trips.click();
  await expect(trips).not.toBeChecked();
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Private profile');

  identity.subject = 'another-traveler';
  await page.goto('/settings');
  await signIn(page);
  const handle = page.getByRole('textbox', { name: 'Profile handle' });
  for (const taken of ['MORGAN', 'Morgan-Lee']) {
    await handle.fill(taken);
    const saved = page.waitForResponse('**/api/settings');
    await handle.press('Enter');
    expect((await saved).status()).toBe(409);
    await expect(page.getByRole('alert')).toContainText('That handle is already taken.');
  }
  await saveHandle(page, 'another');
  await saveHandle(owner, 'morgan');
  await expect(preview).toHaveCount(0);
  await trips.click();
  await expect(preview).toHaveAttribute('href', '/profile/morgan');
  await page.goto('/profile/morgan');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Flights');
});

test('a public profile never falls back to the owner offline shell', async ({ owner }) => {
  await owner.waitForFunction(() => !!navigator.serviceWorker.controller);
  await owner.getByRole('link', { name: 'Settings' }).click();
  await saveHandle(owner, 'morgan');
  const trips = owner.getByRole('switch', { name: /^Show trips/ });
  await trips.click();
  await expect(trips).toBeChecked();
  for (const path of ['/profile', '/profile/logbook']) {
    expect((await owner.goto(path))?.status()).toBe(404);
    await expect(owner.getByRole('heading', { level: 1 })).toHaveText('Page not found');
    await expect(owner.getByRole('navigation')).toHaveCount(0);
  }
  await owner.goto('/profile/morgan');
  await expect(owner.getByRole('heading', { level: 1 })).toHaveText('Flights');
  await expect(owner.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
  await owner.context().setOffline(true);
  await expect(owner.getByRole('status')).toContainText('This profile will open when you reconnect.');
  await expect(owner.getByRole('navigation')).toHaveCount(0);
  await owner.context().setOffline(false);
  await expect(owner.getByRole('heading', { level: 1 })).toHaveText('Flights');
  await owner.context().setOffline(true);
  await expect(owner.reload()).rejects.toThrow(/ERR_INTERNET_DISCONNECTED/);
});

test('retry keeps the original shared page and distinguishes a temporary failure from a private link', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 690 });
  for (const [url, endpoint, kind, title] of [
    ['/profile/morgan/logbook', 'profile/morgan', 'profile', 'Private profile'],
    ['/trip/20240312-LHR-CDG-2-r7_T-9Lp', 'trip', 'trip', 'Trip link unavailable'],
  ]) {
    await page.route(`**/api/${endpoint}`, (route) => route.abort(), { times: 1 });
    await page.goto(url);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Can’t load this ${kind}`);
    await page.getByRole('button', { name: 'Try again' }).press('Enter');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
    await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
    await expect(page).toHaveURL(url);
  }
});

test('an unknown document keeps its 404 status and never opens the owner dashboard', async ({ owner }) => {
  const response = await owner.goto('/missing/page');
  expect(response?.status()).toBe(404);
  await expect(owner.getByRole('heading', { level: 1 })).toHaveText('Page not found');
  await expect(owner.getByRole('navigation')).toHaveCount(0);
  await owner.getByRole('link', { name: 'Open TakeOff' }).click();
  await expect(owner.getByRole('heading', { level: 1 })).toHaveText('Flights');
});
