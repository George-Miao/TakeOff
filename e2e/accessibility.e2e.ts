import { AxeBuilder } from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { addArrival, addButton, arrival, test } from './fixtures';

async function audit(page: Page, state: string) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect.soft(violations, state).toEqual([]);
}

test.describe('Accessibility', { tag: '@a11y' }, () => {
  // Measure the final colors, not an intermediate frame of the page and dialog fades.
  test.use({ reducedMotion: 'reduce' });
  test('sign in, navigate and share a profile from the keyboard', async ({ page, password }) => {
    await page.goto('/');
    const input = page.getByLabel('Owner password');
    await expect(input).toBeVisible();
    await audit(page, 'Sign in');
    await page.goto('/profile');
    await expect(page.getByRole('heading', { name: 'Private profile' })).toBeVisible();
    await audit(page, 'Private profile');
    await page.goto('/flights');
    await input.fill(password);
    await input.press('Enter');
    await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName('Flights');
    await audit(page, 'Flights');
    await addArrival(page);
    await page.getByRole('link', { name: 'Settings' }).press('Enter');
    const sharing = page.getByRole('switch', { name: /^Show statistics/ });
    await expect(sharing).toBeVisible();
    await audit(page, 'Settings');
    await sharing.press('Space');
    await expect(sharing).toBeChecked();
    await page.goto('/profile');
    await expect(page.getByRole('region', { name: 'Flight map and totals' })).toContainText('Lifetime');
    await audit(page, 'Public profile');
  });

  test('airport suggestions take keyboard input and dismiss before the dialog', async ({ owner }) => {
    const trigger = addButton(owner);
    await trigger.press('Enter');
    const dialog = owner.getByRole('dialog', { name: 'Add flight' });
    await expect(dialog).toBeVisible();
    await audit(owner, 'Add flight');
    await dialog.getByRole('button', { name: 'Manual' }).press('Enter');
    const from = dialog.getByRole('combobox', { name: 'From', exact: true });
    await from.fill('RJTT');
    await expect(owner.getByRole('option', { name: /HND/ })).toBeVisible();
    await audit(owner, 'Manual entry with airport suggestions');
    await from.press('ArrowDown');
    await from.press('Enter');
    await expect(from).toHaveValue('HND');
    await owner.keyboard.press('Tab');
    const to = dialog.getByRole('combobox', { name: 'To', exact: true });
    await expect(to).toBeFocused();
    await to.fill('Paris');
    await expect(owner.getByRole('listbox')).toBeVisible();
    await owner.keyboard.press('Escape');
    await expect(owner.getByRole('listbox')).toBeHidden();
    await expect(to).toBeFocused();
    await expect(to).toHaveValue('Paris');
    await owner.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test('logbook and settings dialogs contain focus and return it to the activating control', async ({ owner }) => {
    await addArrival(owner);
    await owner.getByRole('link', { name: 'Logbook' }).press('Enter');
    const entry = arrival(owner);
    await expect(entry).toBeVisible();
    await audit(owner, 'Logbook');
    await entry.press('Enter');
    const details = owner.getByRole('region', { name: 'Flight details' });
    await expect(details.getByRole('button', { name: 'Close', exact: true })).toBeFocused();
    await audit(owner, 'Flight details');
    const expand = owner.getByRole('button', { name: 'Expand globe' });
    await expand.press('Enter');
    await expect(owner.getByRole('dialog', { name: 'Expanded globe' })).toBeVisible();
    await audit(owner, 'Expanded globe');
    await owner.keyboard.press('Escape');
    await expect(expand).toBeFocused();
    const trip = owner.getByRole('button', { name: 'Edit trip' });
    await trip.press('Enter');
    await expect(owner.getByRole('dialog', { name: 'Edit trip' })).toBeVisible();
    await audit(owner, 'Edit trip');
    await owner.keyboard.press('Escape');
    await expect(trip).toBeFocused();
    await owner.keyboard.press('Escape');
    await expect(entry).toBeFocused();

    await entry.press('Enter');
    const edit = owner.getByRole('button', { name: 'Edit flight' });
    await edit.press('Enter');
    await expect(owner.getByRole('dialog', { name: 'Edit flight' })).toBeVisible();
    await audit(owner, 'Edit flight');
    const outcome = owner.getByRole('combobox', { name: 'Your flight record' });
    await outcome.press('Enter');
    await expect(owner.getByRole('option', { name: 'Arrived', selected: true })).toBeVisible();
    await audit(owner, 'Flight record options');
    await owner.keyboard.press('ArrowDown');
    await owner.keyboard.press('Escape');
    await expect(outcome).toBeFocused();
    await expect(outcome).toHaveText('Arrived');
    await owner.keyboard.press('Escape');
    await expect(edit).toBeFocused();
    await owner.keyboard.press('Escape');
    await expect(entry).toBeFocused();

    await owner.getByRole('link', { name: 'Settings' }).press('Enter');
    const importer = owner.getByRole('button', { name: 'Import CSV' });
    await importer.press('Enter');
    const dialog = owner.getByRole('dialog', { name: 'Import flight history' });
    await expect(dialog).toBeVisible();
    await audit(owner, 'Import flight history');
    const close = dialog.getByRole('button', { name: 'Close' });
    await close.press('Shift+Tab');
    await expect(dialog.getByLabel('Choose a CSV file')).toBeFocused();
    await owner.keyboard.press('Tab');
    await expect(close).toBeFocused();
    await owner.keyboard.press('Escape');
    await expect(importer).toBeFocused();
  });
});
