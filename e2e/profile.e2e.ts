import { expect } from '@playwright/test';
import { addArrival, privateNote, test } from './fixtures';

test('a visitor sees only shared statistics and loses access on revocation', async ({ owner, page }) => {
  await addArrival(owner);
  await owner.getByRole('link', { name: 'Settings' }).click();
  const sharing = owner.getByRole('switch', { name: /^Show statistics/ });
  await expect(sharing).not.toBeChecked();
  await page.goto('/profile');
  const privatePage = page.getByRole('status');
  await expect(privatePage).toHaveText('This profile is not shared.');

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
  await expect(page.getByRole('heading', { name: 'Upcoming' })).toHaveCount(0);

  await sharing.click();
  await expect(sharing).not.toBeChecked();
  await page.reload();
  await expect(privatePage).toHaveText('This profile is not shared.');
  await expect(statistics).toBeHidden();
});

test('a public profile never falls back to the owner offline shell', async ({ owner }) => {
  await owner.waitForFunction(() => !!navigator.serviceWorker.controller);
  await owner.getByRole('link', { name: 'Settings' }).click();
  const trips = owner.getByRole('switch', { name: /^Show trips/ });
  await trips.click();
  await expect(trips).toBeChecked();
  await owner.goto('/profile');
  await expect(owner.getByRole('heading', { level: 1 })).toHaveText('Upcoming');
  await expect(owner.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
  await owner.context().setOffline(true);
  await expect(owner.getByRole('status')).toHaveText('Connect to view this page.');
  await expect(owner.reload()).rejects.toThrow(/ERR_INTERNET_DISCONNECTED/);
});
