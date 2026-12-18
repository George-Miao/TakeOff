import { expect } from '@playwright/test';
import { addArrival, arrival, privateNote, test } from './fixtures';

test('share a completed trip independently and revoke it from the same detail', async ({ owner, page }) => {
  await addArrival(owner);
  await owner.setViewportSize({ width: 320, height: 690 });
  await owner.getByRole('link', { name: 'Logbook' }).click();
  await arrival(owner).click();
  const trigger = owner.getByRole('button', { name: 'Share trip' });
  await trigger.click();
  const dialog = owner.getByRole('dialog', { name: 'Share trip' });
  await dialog.getByRole('button', { name: 'Create link' }).click();
  const link = dialog.getByRole('textbox', { name: 'Trip link' });
  await expect(link).toBeVisible();
  const url = await link.inputValue();
  await expect(dialog.getByRole('link', { name: 'Preview' })).toHaveAttribute('href', url);
  await owner.keyboard.press('Escape');
  await expect(trigger).toBeFocused();

  const response = page.waitForResponse('**/api/trip');
  const document = await page.goto(url);
  expect(document?.headers()['cache-control']).toContain('no-store');
  const itinerary = await response;
  expect(itinerary.headers()['cache-control']).toContain('no-store');
  expect(await itinerary.text()).not.toContain(privateNote);
  await expect(page.getByRole('article')).toContainText('LHR');
  await expect(page.getByRole('article')).toContainText('CDG');
  await expect(page.getByRole('main')).not.toContainText('BA304');
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Edit|Share trip|Add flight/ })).toHaveCount(0);
  await trigger.click();
  await expect(link).toHaveValue(url);
  await dialog.getByRole('button', { name: 'Revoke link' }).click();
  await expect(dialog.getByRole('button', { name: 'Create link' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Trip link unavailable');
  await expect(page.getByRole('status')).toContainText('Ask the traveler to send you a new link.');
  await expect(page.getByRole('article')).toHaveCount(0);
  await expect(page.getByText('Shared trip')).toHaveCount(0);
});

test('a visitor sees only shared statistics and loses access on revocation', async ({ owner, page }) => {
  await addArrival(owner);
  await owner.getByRole('link', { name: 'Settings' }).click();
  const sharing = owner.getByRole('switch', { name: /^Show statistics/ });
  await expect(sharing).not.toBeChecked();
  await page.goto('/profile');
  const privatePage = page.getByRole('heading', { level: 1, name: 'Private profile' });
  await expect(privatePage).toBeVisible();
  await expect(page.getByRole('navigation')).toHaveCount(0);

  await sharing.click();
  await expect(sharing).toBeChecked();
  const response = page.waitForResponse('**/api/profile');
  const document = await page.reload();
  const profile = await response;
  expect(document?.headers()['cache-control']).toContain('no-store');
  expect(profile.headers()['cache-control']).toContain('no-store');
  const payload = await profile.text();
  expect(payload).not.toContain(privateNote);
  expect(payload).not.toContain('BA304');
  const statistics = page.getByRole('region', { name: 'Flight statistics' });
  await expect(statistics).toContainText('LHR');
  await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: 'Flights' })).toHaveCount(0);

  await sharing.click();
  await expect(sharing).not.toBeChecked();
  await page.reload();
  await expect(privatePage).toBeVisible();
  await expect(statistics).toBeHidden();
});

test('a public profile never falls back to the owner offline shell', async ({ owner }) => {
  await owner.waitForFunction(() => !!navigator.serviceWorker.controller);
  await owner.getByRole('link', { name: 'Settings' }).click();
  const trips = owner.getByRole('switch', { name: /^Show trips/ });
  await trips.click();
  await expect(trips).toBeChecked();
  await owner.goto('/profile');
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
