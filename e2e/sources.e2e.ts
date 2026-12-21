import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { addArrival, addButton, privateNote, test } from './fixtures';

async function change(page: Page, action: string) {
  const sources = page.getByRole('region', { name: 'Sources' });
  const saved = page.waitForResponse('**/api/source');
  await sources.getByRole('button', { name: action }).click();
  const response = await saved;
  expect(response.status()).toBe(200);
  await expect(sources.getByRole('radio', { name: 'None' })).toBeEnabled();
  return response.json();
}

test('personal budgets above the free allowances persist for each provider', async ({ owner }) => {
  await owner.goto('/settings');
  const sources = owner.getByRole('region', { name: 'Sources' });
  const limit = sources.getByRole('spinbutton', { name: 'Monthly limit' });
  for (const [name, units] of [['FlightAware', '2500'], ['AeroDataBox', '5000']] as const) {
    await sources.getByRole('radio', { name }).check();
    await sources.getByLabel('API key').fill(randomUUID());
    await limit.fill(units);
    await change(owner, 'Save source');
    await owner.reload();
    await expect(limit).toHaveValue(units);
    expect((await (await owner.request.get('/api/overview')).json()).usage).toMatchObject({
      provider: name, limit: Number(units),
    });
  }
  await sources.getByRole('radio', { name: 'FlightAware' }).check();
  await expect(limit).toHaveValue('2500');
});

for (const match of [false, true]) {
  test(`switch providers and ${match ? 'retry failed matches' : 'keep existing flights by default'}`, async ({ owner }) => {
    await owner.goto('/settings');
    const sources = owner.getByRole('region', { name: 'Sources' });
    const key = sources.getByLabel('API key');
    const limit = sources.getByRole('spinbutton', { name: 'Monthly limit' });
    const original = randomUUID();
    const replacement = randomUUID();
    const picker = sources.getByRole('radiogroup', { name: 'Status check frequency' });
    await expect(picker).toHaveCount(0);
    await sources.getByRole('radio', { name: 'FlightAware' }).check();
    await expect(limit).toHaveValue('1000');
    await expect(limit).toHaveAccessibleDescription('Personal: up to $5 free (1,000 units)');
    await expect(picker).toHaveAccessibleDescription(/100 requests per trip · 100 units.*10 flights/);
    await key.fill(original);
    await change(owner, 'Save source');
    await expect(key).toHaveValue('');
    await expect(picker).toHaveAccessibleDescription(/100 requests per trip · 100 units.*10 flights/);
    await addButton(owner).click();
    const dialog = owner.getByRole('dialog', { name: 'Add flight' });
    await dialog.getByRole('textbox', { name: 'Flight number' }).fill('BA304');
    await expect(dialog.getByRole('button', { name: 'Search flights' })).toBeEnabled();
    await owner.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    const backup = await (await owner.request.get('/api/backup')).json();
    const flight = {
      id: randomUUID(), tripId: randomUUID(), number: 'BA304', date: '2099-03-12', departure: '2099-03-12T09:00:00Z',
      from: 'LHR', to: 'CDG', source: 'flightaware', sourceId: 'original-booking', outcome: 'planned',
      seat: '14A', notes: privateNote,
    };
    await owner.getByLabel('Choose backup').setInputFiles({
      name: 'upcoming.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ ...backup, flights: [flight] })),
    });
    await Promise.all([
      owner.waitForEvent('load'),
      owner.getByRole('button', { name: 'Replace logbook' }).click(),
    ]);
    await expect(sources.getByRole('radio', { name: 'FlightAware' })).toBeChecked();
    await sources.getByRole('radio', { name: 'AeroDataBox' }).check();
    await expect(limit).toHaveAccessibleDescription('Basic: 400 units free (up to 200 checks)');
    await expect(picker).toHaveAccessibleDescription(/10 requests per trip · 20 units.*20 flights/);
    await picker.getByRole('radio', { name: 'Low' }).check();
    await expect(picker).toHaveAccessibleDescription(/5 requests per trip · 10 units.*40 flights/);
    await sources.getByRole('radio', { name: 'FlightAware' }).check();
    await expect(picker.getByRole('radio', { name: 'Mid' })).toBeChecked();
    await sources.getByRole('radio', { name: 'AeroDataBox' }).check();
    await picker.getByRole('radio', { name: 'Low' }).check();
    await key.fill(replacement);
    // The two-unit match fails locally, before any provider request is sent.
    await limit.fill('1');
    await expect(picker).toHaveAccessibleDescription(/5 requests per trip · 10 units.*0 flights/);
    const choices = sources.getByRole('radiogroup', { name: 'Upcoming flights' });
    await expect(choices.getByRole('radio')).toHaveCount(2);
    await expect(choices.getByRole('radio', { name: 'Keep existing flights as-is' })).toBeChecked();
    const all = choices.getByRole('radio', { name: 'Match all affected upcoming flights' });
    await expect(all).not.toBeChecked();
    await expect(sources).toContainText('1 search · 2 units');
    if (match) await all.check();
    const result = await change(owner, 'Save source');
    await expect(picker.getByRole('radio', { name: 'Low' })).toBeChecked();
    expect(result).toEqual({ matched: 0, missing: 0, ambiguous: 0, failed: match ? 1 : 0 });
    if (match) {
      await expect(sources.getByRole('status')).toHaveText('1 failed');
      expect(await change(owner, 'Retry matching')).toEqual(result);
    }
    await expect(key).toHaveValue('');
    const overview = await owner.request.get('/api/overview');
    expect((await overview.json()).usage).toMatchObject({ provider: 'AeroDataBox', enabled: true, used: 0, limit: 1 });
    const saved = await owner.request.get('/api/backup');
    expect(await saved.json()).toMatchObject({ settings: { checkFrequency: 'low' }, flights: [flight] });
    for (const response of [overview, saved]) {
      const text = await response.text();
      expect(text).not.toContain(original);
      expect(text).not.toContain(replacement);
    }

    await sources.getByRole('radio', { name: 'None' }).check();
    await expect(picker).toBeHidden();
    await change(owner, 'Remove key');
    await owner.reload();
    await expect(sources.getByRole('radio', { name: 'None' })).toBeChecked();
    await addButton(owner).click();
    await expect(owner.getByRole('button', { name: 'Search flights' })).toBeDisabled();
    await expect(owner.getByRole('radiogroup', { name: 'Status check frequency' })).toHaveCount(0);
    expect((await (await owner.request.get('/api/backup')).json()).flights).toEqual([flight]);
  });
}

test.describe('without a key encryption secret', () => {
  test.use({ auth: { TAKEOFF_KEY_SECRET: '' } });

  test('key storage is unavailable but manual flights still sync', async ({ owner }) => {
    await owner.goto('/settings');
    const sources = owner.getByRole('region', { name: 'Sources' });
    await sources.getByRole('radio', { name: 'FlightAware' }).check();
    await expect(sources.getByLabel('API key')).toBeDisabled();
    await expect(sources.getByRole('button', { name: 'Save source' })).toBeDisabled();
    await addArrival(owner);
    const backup = await owner.request.get('/api/backup');
    expect((await backup.json()).flights).toMatchObject([{ number: 'BA304', source: 'manual', notes: privateNote }]);
  });
});
