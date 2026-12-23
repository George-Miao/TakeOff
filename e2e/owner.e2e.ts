import { expect, type CDPSession, type Locator, type Page, type Route } from '@playwright/test';
import { addArrival, addButton, arrival, privateNote, saveHandle, signIn, test } from './fixtures';

async function currentPage(page: Page, name: string) {
  await expect(page).toHaveURL(`/${name.toLowerCase()}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName(name);
  const main = page.getByRole('navigation', { name: 'Main' });
  await expect(main.getByRole('link', { name })).toHaveAttribute('aria-current', 'page');
}

test('sign-in preserves a direct link, and Back and Forward restore the active page', async ({ page }) => {
  await page.goto('/settings');
  await signIn(page);
  await currentPage(page, 'Settings');
  await page.getByRole('link', { name: 'Logbook' }).click();
  await currentPage(page, 'Logbook');
  await page.goBack();
  await currentPage(page, 'Settings');
  await page.goForward();
  await currentPage(page, 'Logbook');
  await page.goto('/');
  await currentPage(page, 'Flights');
});

test('the icon spins for at least half a second and stays active until sync finishes', async ({ owner }) => {
  const now = Date.now();
  await owner.clock.install({ time: now });
  await owner.clock.pauseAt(now + 1000);
  const synced = owner.getByRole('button', { name: /^Synced/ });
  const syncing = owner.getByRole('button', { name: 'Syncing' });

  const refreshed = owner.waitForResponse('**/api/overview');
  await synced.click();
  await (await refreshed).finished();
  await expect(syncing).toHaveText('');
  await owner.clock.runFor(499);
  await expect(syncing).toBeVisible();
  expect(await syncing.evaluate((button) => button.getAnimations({ subtree: true }).some(
    (animation) => animation instanceof CSSAnimation && animation.playState === 'running',
  ))).toBe(true);
  await owner.clock.runFor(1);
  await expect(synced).toBeEnabled();

  const held = Promise.withResolvers<Route>();
  await owner.route('**/api/overview', (route) => held.resolve(route), { times: 1 });
  await synced.click();
  const request = await held.promise;
  await owner.clock.runFor(1000);
  await expect(syncing).toBeDisabled();
  await request.continue();
  await expect(synced).toBeEnabled();
});

test('a failed refresh with no pending edits shows a warning until a successful retry', async ({ owner }) => {
  const synced = owner.getByRole('button', { name: /^Synced/ });
  const failed = owner.getByRole('button', { name: /^Sync failed/ });
  for (const endpoint of ['sync', 'overview']) {
    await owner.route(`**/api/${endpoint}`, (route) => route.fulfill({
      status: 503, json: { error: 'Try again later.' },
    }), { times: 1 });
    await synced.click();
    await expect(owner.getByRole('alert')).toContainText('Try again later.');
    await expect(failed).toHaveText('');
    await expect(failed.locator('.lucide-cloud-alert')).toBeVisible();
    await expect(failed.locator('.lucide-cloud-check')).toHaveCount(0);
    if (endpoint === 'overview') {
      await owner.getByRole('button', { name: 'Dismiss' }).click();
      await expect(failed).toBeEnabled();
    }
    await failed.click();
    await expect(synced).toBeEnabled();
    await expect(owner.getByRole('alert')).toHaveCount(0);
  }
});

async function expectClearOfBar(page: Page, content: Locator) {
  await content.waitFor({ state: 'attached' });
  await page.locator('.app-shell').evaluate((shell) => {
    shell.scrollTop = shell.scrollHeight;
    window.scrollTo(0, document.documentElement.scrollHeight);
    const { promise, resolve } = Promise.withResolvers<number>();
    requestAnimationFrame(() => requestAnimationFrame(resolve));
    return promise;
  });
  const bar = page.getByRole('contentinfo').filter({ has: page.getByRole('navigation', { name: 'Main' }) });
  await expect.poll(async () => {
    const last = (await content.boundingBox())!;
    return (await bar.boundingBox())!.y - (last.y + last.height);
  }).toBeGreaterThan(0);
}

test('the last content clears the floating navbar on wide and mobile screens', async ({ owner }) => {
  await addArrival(owner);
  const tabs = owner.getByRole('navigation', { name: 'Main' });
  for (const width of [980, 390]) {
    await owner.setViewportSize({ width, height: 540 });
    await tabs.getByRole('link', { name: 'Flights' }).click();
    await expectClearOfBar(owner, owner.getByRole('link', { name: 'TakeOff on GitHub' }));
    await tabs.getByRole('link', { name: 'Logbook' }).click();
    await expectClearOfBar(owner, arrival(owner));
    await tabs.getByRole('link', { name: 'Settings' }).click();
    await currentPage(owner, 'Settings');
    await expectClearOfBar(owner, owner.locator('.preferences'));
  }
});

test('the compact bottom bar stays accessible across scrolling and page changes', async ({ owner }) => {
  await owner.setViewportSize({ width: 980, height: 540 });
  const tabs = owner.getByRole('navigation', { name: 'Main' });
  const flights = tabs.getByRole('link', { name: 'Flights' });
  await tabs.getByRole('link', { name: 'Settings' }).click();
  await currentPage(owner, 'Settings');
  await expect(owner.getByRole('banner')).toHaveCount(0);
  await expect(flights).toHaveText('');
  const bar = owner.getByRole('contentinfo').filter({ has: tabs });
  await expect.poll(async () => (await bar.boundingBox())!.y).toBeGreaterThan(450);
  await owner.mouse.wheel(0, 340);
  await expect.poll(() => owner.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await expect(tabs.getByRole('link', { name: 'Settings' })).toHaveAttribute('aria-current', 'page');
  await expect(owner.getByRole('button', { name: /^Synced/ })).toBeInViewport();
  const add = addButton(owner);
  await add.press('Enter');
  await expect(owner.getByRole('dialog', { name: 'Add flight' })).toBeVisible();
  await owner.keyboard.press('Escape');
  await expect(add).toBeFocused();
  await owner.keyboard.press('Control+Home');
  await expect.poll(() => owner.evaluate(() => window.scrollY)).toBe(0);
  await expect(bar).toBeInViewport();
  await flights.click();
  await currentPage(owner, 'Flights');
  await expect(flights).toHaveAttribute('aria-current', 'page');
  await expect(bar).toBeInViewport();
});

test('Add flight is interactive over the wide flights panel', async ({ owner }) => {
  await owner.setViewportSize({ width: 1000, height: 760 });
  await addButton(owner).click();
  const editor = owner.getByRole('dialog', { name: 'Add flight' });
  const search = editor.getByRole('button', { name: 'Search flights' });
  await expect(search).toBeVisible();
  await expect(search).toBeDisabled();
  await expect(editor.getByRole('combobox', { name: 'From', exact: true })).toBeVisible();
  const number = editor.getByRole('textbox', { name: /^Flight number/ });
  await number.click({ position: { x: 20, y: 20 } });
  await expect(number).toBeFocused();
  await owner.mouse.click(80, 140);
  await expect(editor).toBeHidden();
  await expect(addButton(owner)).toBeFocused();
});

test('the editor keeps its header while scrolling and dismisses only on an outside click', async ({ owner }) => {
  await owner.setViewportSize({ width: 390, height: 680 });
  const trigger = addButton(owner);
  await trigger.click();
  const editor = owner.getByRole('dialog', { name: 'Add flight' });
  const from = editor.getByRole('combobox', { name: 'From', exact: true });
  await from.fill('NEW');
  const lastAirport = owner.getByRole('option').last();
  const [code] = (await lastAirport.innerText()).split(/\s/);
  await lastAirport.click();
  await expect(from).toHaveValue(code);

  const notes = editor.getByRole('textbox', { name: 'Notes' });
  await notes.fill('Travel notes\n'.repeat(12));
  await expect(notes).toBeInViewport();
  const settings = editor.getByRole('button', { name: 'Trip settings' });
  await settings.click();
  const trip = owner.getByRole('dialog', { name: 'Trip settings' });
  const hide = trip.getByRole('checkbox', { name: /Hide trip/ });
  await hide.check();
  await trip.getByRole('button', { name: 'Apply' }).click();
  await expect(settings).toBeFocused();
  await settings.click();
  await expect(hide).toBeChecked();
  await owner.keyboard.press('Escape');
  await expect(editor).toBeVisible();
  await expect(editor.getByRole('button', { name: 'Close', exact: true })).toBeInViewport({ ratio: 1 });
  await owner.mouse.click(4, 4);
  await expect(editor).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('a saved flight opens in the Logbook panel and its direct link works on a new device', async ({ owner, page }) => {
  await addArrival(owner);
  await owner.getByRole('link', { name: 'Logbook' }).click();
  await arrival(owner).click();
  const details = owner.getByRole('region', { name: 'Flight details' });
  await expect(details).toContainText(privateNote);
  await expect(owner).toHaveURL(/\/flights\/[^/?#]+$/);
  const link = owner.url();
  const edit = details.getByRole('button', { name: 'Edit flight' });
  await edit.click();
  await expect(owner.getByRole('dialog', { name: 'Edit flight' })).toBeVisible();
  await owner.mouse.click(4, 4);
  await expect(edit).toBeFocused();
  await expect(owner).toHaveURL(link);
  await owner.goBack();
  await expect(details).toBeHidden();
  await currentPage(owner, 'Logbook');
  await owner.goForward();
  await expect(details).toContainText(privateNote);
  await owner.keyboard.press('Escape');
  await currentPage(owner, 'Logbook');

  const firstSync = Promise.withResolvers<Route>();
  await page.route('**/api/sync', route => firstSync.resolve(route), { times: 1 });
  await page.goto(link);
  await signIn(page);
  const request = await firstSync.promise;
  await expect(page.getByRole('status')).toContainText('Loading flights');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await request.continue();
  await expect(page.getByRole('region', { name: 'Flight details' })).toContainText(privateNote);
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await currentPage(page, 'Flights');

  await page.goto(link);
  await page.getByRole('button', { name: 'Edit flight' }).click();
  await page.getByRole('button', { name: 'Delete flight' }).click();
  await page.getByRole('button', { name: 'Confirm deletion' }).click();
  await currentPage(page, 'Flights');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.goto(link);
  await expect(page.getByRole('region', { name: 'Flight details' })).toContainText('Flight not found');
  await page.getByRole('link', { name: 'Open logbook' }).click();
  await currentPage(page, 'Logbook');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

async function importItinerary(owner: Page) {
  await owner.getByRole('link', { name: 'Settings' }).click();
  await owner.getByRole('button', { name: 'Import CSV' }).click();
  await owner.getByLabel('Choose a CSV file').setInputFiles({
    name: 'upcoming.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from([
      'Flight Code,Departure Airport Code,Arrival Airport Code,Ownership,Scheduled Departure,Scheduled Arrival',
      'KE84,JFK,ICN,mine,2099-12-19 10:30,2099-12-20 16:15',
      'KE717,ICN,NRT,mine,2099-12-20 18:00,2099-12-20 20:20',
      'NH109,JFK,HND,mine,2099-12-24 13:05,2099-12-25 17:40',
      'BA304,LHR,CDG,mine,2024-03-12 09:00,2024-03-12 11:10',
    ].join('\n')),
  });
  for (const row of [2, 3, 4]) {
    const name = `Action for row ${row}`;
    await owner.getByRole('combobox', { name }).click();
    await owner.getByRole('listbox', { name }).getByRole('option', { name: 'Add as upcoming' }).click();
  }
  await owner.getByRole('button', { name: 'Review 4 flights' }).click();
  await owner.getByRole('checkbox', { name: /I flew/ }).check();
  await owner.getByRole('button', { name: 'Save 4 flights' }).click();
  await owner.getByRole('link', { name: 'Flights' }).click();
}

async function connectAero(owner: Page) {
  const sources = owner.getByRole('region', { name: 'Sources' });
  await expect(sources.getByRole('radio', { name: 'None' })).toBeChecked();
  await sources.getByRole('radio', { name: 'AeroDataBox' }).check();
  await sources.getByLabel('API key').fill('test-aerodatabox-key');
  await expect(sources.getByRole('spinbutton', { name: 'Monthly limit' })).toHaveValue('400');
  const updated = owner.waitForResponse('**/api/source');
  await sources.getByRole('button', { name: 'Save source' }).click();
  expect((await updated).status()).toBe(200);
  await expect(sources.getByLabel('API key')).toBeEnabled();
  await expect(sources.getByLabel('API key')).toHaveValue('');
  await expect(owner.getByRole('button', { name: /^Synced/ })).toBeVisible();
}

test('a flight keeps its status check override until it rejoins the current default', async ({ owner }) => {
  await importItinerary(owner);
  const picker = owner.getByRole('radiogroup', { name: 'Status check frequency' });
  const low = picker.getByRole('radio', { name: 'Low', exact: true });
  const mid = picker.getByRole('radio', { name: 'Mid', exact: true });
  const high = picker.getByRole('radio', { name: 'High', exact: true });
  const estimate = async () => Number((await picker.getByText(/requests per trip/).innerText()).match(/\d+/)?.[0]);
  const edit = owner.getByRole('button', { name: 'Edit flight' });
  const save = owner.getByRole('button', { name: 'Save changes' });

  await owner.getByRole('link', { name: 'Settings' }).click();
  await connectAero(owner);
  const sources = owner.getByRole('region', { name: 'Sources' });
  await expect(sources.getByRole('radio', { name: 'Mid' })).toBeChecked();
  await expect(picker).toHaveAccessibleDescription(/About \d+ requests per trip/);
  const midRequests = await estimate();
  await low.click();
  await expect(low).toBeChecked();
  expect(await estimate()).toBeLessThan(midRequests);
  await owner.getByRole('link', { name: 'Flights' }).click();
  await owner.getByRole('button', { name: /KE717/ }).click();
  const url = owner.url();
  await edit.click();
  await expect(picker.getByRole('radio', { name: 'Default (Low)' })).toBeChecked();
  const inheritedRequests = await estimate();
  await high.check();
  expect(await estimate()).toBeGreaterThan(inheritedRequests);
  await save.click();
  await expect(edit).toBeVisible();
  await owner.keyboard.press('Escape');
  await owner.getByRole('link', { name: 'Settings' }).click();
  await mid.click();
  await expect(mid).toBeChecked();
  await owner.goto(url);
  await edit.click();
  await expect(high).toBeChecked();
  const inherit = picker.getByRole('radio', { name: 'Default (Mid)' });
  await inherit.check();
  await save.click();
  await expect(save).toBeHidden();
  await edit.click();
  await expect(inherit).toBeChecked();
});

test('flight details refresh only the open flight and disable refresh without a key or offline', async ({ owner }) => {
  await importItinerary(owner);
  const checks: string[] = [];
  owner.on('request', (req) => {
    if (req.url().endsWith('/api/refresh')) checks.push(req.postDataJSON().id);
  });
  const refresh = owner.getByRole('button', { name: 'Refresh flight status' });
  await owner.getByRole('link', { name: 'Settings' }).click();
  await expect(owner.getByRole('region', { name: 'Sources' })).toBeVisible();
  await expect(refresh).toHaveCount(0);
  await expect(owner.getByRole('combobox', { name: 'Flight to refresh' })).toHaveCount(0);
  await owner.getByRole('link', { name: 'Flights' }).click();
  await owner.getByRole('button', { name: /KE717/ }).click();
  await expect(owner.getByRole('region', { name: 'Flight details' })).toBeVisible();
  const id = new URL(owner.url()).pathname.split('/').at(-1);
  await refresh.scrollIntoViewIfNeeded();
  const button = (await refresh.boundingBox())!;
  const edit = (await owner.getByRole('button', { name: 'Edit flight' }).boundingBox())!;
  expect(button.x + button.width).toBeLessThan(edit.x);
  expect(button.y).toBeCloseTo(edit.y, 0);
  await expect(refresh).toBeDisabled();
  const link = owner.url();
  // Without a flight number only regional feeds are eligible. This far-future
  // leg is outside their live window, so no external service is contacted.
  await owner.getByRole('button', { name: 'Edit flight' }).click();
  await owner.getByRole('textbox', { name: /^Flight number/ }).clear();
  await owner.getByRole('button', { name: 'Save changes' }).click();
  await expect(owner.getByRole('dialog', { name: 'Edit flight' })).toBeHidden();
  await owner.keyboard.press('Escape');
  await owner.getByRole('link', { name: 'Settings' }).click();
  await connectAero(owner);
  await owner.goto(link);
  await expect(refresh).toBeEnabled();
  expect(checks).toEqual([]);
  await refresh.click();
  await expect(owner.getByRole('alert')).toContainText('No matching flight report');
  expect(checks).toEqual([id]);
  await owner.context().setOffline(true);
  await expect(refresh).toBeDisabled();
});

test('public tabs show all shared trips and an aggregate logbook without owner controls', async ({ owner, page }) => {
  await importItinerary(owner);
  await owner.getByRole('article').getByText('10:30', { exact: true }).click();
  const detail = owner.getByRole('region', { name: 'Flight details' });
  await detail.getByRole('button', { name: 'Edit trip' }).click();
  const editor = owner.getByRole('dialog', { name: 'Edit trip' });
  await editor.getByRole('button', { name: 'Join trip' }).click();
  await editor.getByRole('button', { name: 'Save trip' }).click();
  await expect(detail).toContainText('Trip · 2 flights');
  await owner.keyboard.press('Escape');
  await owner.getByRole('link', { name: 'Settings' }).click();
  await saveHandle(owner, 'morgan');
  const trips = owner.getByRole('switch', { name: /^Show trips/ });
  const stats = owner.getByRole('switch', { name: /^Show statistics/ });
  await trips.click();
  await expect(trips).toBeChecked();
  await stats.click();
  await expect(stats).toBeChecked();

  const response = page.waitForResponse('**/api/profile/morgan');
  await page.goto('/profile/morgan');
  expect(await (await response).text()).not.toMatch(/KE84|KE717|NH109|BA304|tripId/);
  const routes = page.getByRole('region', { name: 'Routes', exact: true });
  await expect(routes).toContainText('3 flights');
  await expect(page.getByRole('img', { name: /World globe/ })).toBeVisible();
  await expect(page.getByRole('article')).toContainText('Korean Air');
  await expect(page.getByRole('article')).not.toContainText('Terminal');
  const itinerary = page.locator('.map-content');
  await expect(itinerary.getByText('1h 45m at ICN')).toBeVisible();
  await expect(itinerary.getByText('NRT', { exact: true })).toBeVisible();
  await expect(itinerary.getByText('HND', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Add flight|Refresh|Edit|New York/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Settings' })).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('link', { name: 'Logbook' }).click();
  await expect(page).toHaveURL('/profile/morgan/logbook');
  const period = page.getByRole('combobox', { name: 'Statistics period' });
  await expect(period).toHaveText('Lifetime');
  expect((await page.reload())?.headers()['cache-control']).toContain('no-store');
  await period.click();
  await expect(page.getByRole('option', { name: '2099' })).toHaveCount(0);
  await page.getByRole('option', { name: '2024' }).click();
  const header = page.getByRole('region', { name: 'Flight map and totals' });
  await expect(header).toContainText('2024');
  await expect(header.getByText('Great-circle distance')).toBeVisible();
  await expect(header.getByText('1h 10m')).toBeVisible();
  const milestones = header.getByRole('region', { name: 'Milestones' });
  await expect(milestones).toContainText(/0\.\d+× Around Earth/);
  await expect(milestones).toContainText(/0\.\d+% To the Moon/);
  const activity = page.getByRole('region', { name: 'Flight activity' });
  await expect(activity.getByRole('button', { name: 'Mar 2024: 1 flight' })).toBeVisible();
  await activity.getByRole('combobox', { name: 'Activity metric' }).click();
  await page.getByRole('option', { name: 'Flight time' }).click();
  await expect(activity.getByRole('button', { name: 'Mar 2024: 1h 10m' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Most flown' })).toContainText('British Airways');
  const records = page.getByRole('region', { name: 'Personal records' });
  await expect(records).toContainText('Longest flight');
  await expect(records.getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Tails' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Arrival report' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /Top routes/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Entries/ })).toHaveCount(0);
  await expect(page.getByRole('main')).not.toContainText('ICN');
  await page.getByRole('link', { name: 'Flights' }).click();
  await expect(page.getByRole('article')).toContainText('Seoul');

  await stats.click();
  await expect(stats).not.toBeChecked();
  await page.goto('/profile/morgan/logbook');
  await expect(page).toHaveURL('/profile/morgan');
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await expect(page.getByRole('article')).toContainText('Seoul');
});

test('the next trip opens from its times or keyboard without making the detail card editable on click', async ({ owner }) => {
  await importItinerary(owner);
  const card = owner.getByRole('article').filter({ hasText: 'KE84' });
  const route = card.getByRole('button', { name: /New York to Seoul/ });
  const panel = owner.getByRole('region', { name: 'Flight details' });
  const dialog = owner.getByRole('dialog', { name: 'Flight details' });
  await card.getByText('10:30', { exact: true }).click();
  await expect(owner).toHaveURL(/\/flights\/[^/?#]+$/);
  await expect(panel).toContainText('KE84');
  await expect(owner.getByRole('img', { name: /World globe: JFK to ICN/ })).toBeInViewport();
  await expect(panel.getByText('15h 45m', { exact: true })).toBeVisible();
  await expect(panel).toContainText('Possible connection 1h 45m at ICN');
  await panel.getByRole('article').getByText('10:30', { exact: true }).click();
  await expect(panel).toBeVisible();
  await owner.keyboard.press('Escape');
  await expect(route).toBeFocused();
  await owner.keyboard.press('Enter');
  const edit = panel.getByRole('button', { name: 'Edit flight' });
  await expect(edit).toBeVisible();
  const link = owner.url();
  await edit.click();
  const flight = owner.getByRole('dialog', { name: 'Edit flight' });
  await expect(flight.getByLabel('Flight number')).toHaveValue('KE84');
  await expect(flight.getByRole('combobox', { name: 'Group flights' })).toHaveCount(0);
  await flight.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(owner).toHaveURL(link);
  await expect(edit).toBeFocused();

  await panel.getByRole('button', { name: 'Edit trip' }).click();
  const editor = owner.getByRole('dialog', { name: 'Edit trip' });
  await expect(editor.getByLabel('Flight number')).toHaveCount(0);
  const trip = editor.getByRole('combobox', { name: 'Group flights' });
  await trip.click();
  await owner.getByRole('group', { name: 'Merge with a trip' }).getByRole('option', { name: /KE717/ }).click();
  const joined = editor.getByText(/apply to all 2 flights/);
  await expect(joined).toBeVisible();
  await trip.click();
  await owner.getByRole('option', { name: 'Keep as a separate trip' }).click();
  await expect(joined).toBeHidden();
  await expect(trip).toHaveText('Keep as a separate trip');
  await editor.getByRole('button', { name: 'Join trip' }).click();
  await editor.getByRole('checkbox', { name: /Mute trip/ }).check();
  await editor.getByRole('button', { name: 'Save trip' }).click();
  await expect(panel).toContainText('Trip · 2 flights');
  await expect(panel).toContainText('Muted');
  await expect(owner.getByRole('img', { name: /World globe: 3 airports/ })).toBeInViewport();
  await expect(dialog).toHaveCount(0);
  await owner.setViewportSize({ width: 390, height: 800 });
  await expect(dialog.getByRole('img', { name: /World globe: JFK to ICN/ })).toBeVisible();
  const mobileEdit = dialog.getByRole('button', { name: 'Edit flight' });
  const connection = dialog.getByRole('button', { name: /KE717/ });
  await connection.scrollIntoViewIfNeeded();
  await expect(connection).toBeInViewport();
  const sheet = (await dialog.boundingBox())!;
  for (const row of [dialog.getByRole('article'), connection]) {
    const box = (await row.boundingBox())!;
    expect(box.x).toBeCloseTo(sheet.x, 0);
    expect(box.x + box.width).toBeCloseTo(sheet.x + sheet.width, 0);
  }
  await expect(mobileEdit).toBeInViewport({ ratio: 1 });
  await mobileEdit.click();
  await flight.getByLabel('Seat', { exact: true }).fill('14A');
  await flight.getByRole('button', { name: 'Save changes' }).click();
  await expect(dialog.getByText('14A')).toBeVisible();
  await expect(dialog).toContainText('Muted');
  await expect(connection).toBeVisible();
});

// Native touch input lets Chromium take over the gesture when panning is allowed.
async function swipeUp(touch: CDPSession, x: number, y: number) {
  for (const dy of [0, 30, 60, 90, 120]) {
    await touch.send('Input.dispatchTouchEvent', {
      type: dy ? 'touchMove' : 'touchStart',
      touchPoints: [{ x, y: y - dy }],
    });
  }
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

test('mobile maps pin at the top while the next section scrolls over them', async ({ owner }) => {
  await owner.emulateMedia({ reducedMotion: 'reduce' });
  await owner.setViewportSize({ width: 365, height: 740 });
  await importItinerary(owner);
  const touch = await owner.context().newCDPSession(owner);
  for (const name of ['Routes', 'Flight map and totals']) {
    if (name === 'Flight map and totals') await owner.getByRole('link', { name: 'Logbook' }).click();
    const panel = owner.getByRole('region', { name });
    await expect(panel).toBeVisible();
    await expect(owner.getByRole('banner')).toHaveCount(0);
    expect(await panel.boundingBox()).toMatchObject({ x: 0, y: 0, width: 365 });
    await expect(addButton(owner)).toBeInViewport();
    await expect(owner.getByRole('button', { name: /Refresh now/ })).toBeInViewport();

    const globe = panel.getByRole('img', { name: /World globe/ });
    const pixels = () => globe.evaluate(globePixels);
    const before = await pixels();
    const map = (await panel.locator('.tg-globe').boundingBox())!;
    await swipeUp(touch, map.x + map.width / 2, map.y + map.height / 2);
    await expect.poll(pixels).not.toEqual(before);
    expect(await owner.evaluate(() => window.scrollY)).toBe(0);

    await panel.evaluate((el) => {
      const { top, height } = el.getBoundingClientRect();
      window.scrollBy(0, top + height / 2);
    });
    await expect.poll(() => panel.evaluate((el) => {
      const { top, width, height } = el.getBoundingClientRect();
      const visibleAt = (y: number) => el.contains(document.elementFromPoint(width / 2, y));
      return { top, upper: visibleAt(height / 4), lower: visibleAt(height * 0.75) };
    })).toEqual({ top: 0, upper: true, lower: false });
  }
});

test('the mobile Logbook header resizes smoothly into and out of a year without arrivals', async ({ owner }) => {
  await owner.setViewportSize({ width: 390, height: 844 });
  await importItinerary(owner);
  await owner.getByRole('link', { name: 'Logbook' }).click();
  const header = owner.getByRole('region', { name: 'Flight map and totals' });
  const period = header.getByRole('combobox', { name: 'Statistics period' });

  for (const year of ['2099', 'Lifetime']) {
    await period.click();
    const [heights] = await Promise.all([
      header.evaluate(async (element, year) => {
        const sizes = [element.clientHeight];
        do {
          const frame = Promise.withResolvers<number>();
          requestAnimationFrame(frame.resolve);
          await frame.promise;
          sizes.push(element.clientHeight);
        } while (!element.textContent?.includes(year) || element.getAnimations().some(a => a.playState === 'running'));
        return sizes;
      }, year),
      owner.getByRole('option', { name: year }).click(),
    ]);
    const start = heights[0];
    const end = heights.at(-1)!;
    expect(heights.some(h => h > Math.min(start, end) && h < Math.max(start, end))).toBe(true);
    await expect(header.getByText('A sky unwritten')).toHaveCount(year === '2099' ? 1 : 0);
    await expect(owner.getByRole('region', { name: 'Flight activity' })).toHaveCount(year === '2099' ? 0 : 1);
    await expect(period).toBeInViewport();
  }
});

function globePixels(canvas: HTMLCanvasElement) {
  // Sample the center of the map, not the canvas extension behind the Logbook totals.
  const y = canvas.height * canvas.parentElement!.clientHeight / (2 * canvas.clientHeight);
  return Array.from(canvas.getContext('2d')!.getImageData(0, y, canvas.width, 1).data);
}

// Redrawing the same coastlines can differ slightly at antialiased edges.
function pixelDifference(a: number[], b: number[]) {
  return a.reduce((sum, channel, i) => sum + Math.abs(channel - b[i]), 0) / a.length;
}

test('Fit routes moves through intermediate views and yields to manual rotation', async ({ owner }) => {
  await importItinerary(owner);
  const globe = owner.getByRole('img', { name: /World globe: 4 airports/ });
  await expect(globe).toBeVisible();
  const now = Date.now();
  await owner.clock.install({ time: now });
  await owner.clock.pauseAt(now + 1000);
  const pixels = () => globe.evaluate(globePixels);
  const fitted = await pixels();
  await globe.press('ArrowRight');
  await globe.press('+');
  await owner.clock.fastForward(1000);
  const adjusted = await pixels();

  await owner.getByRole('button', { name: 'Fit routes' }).click();
  await owner.clock.fastForward(300);
  const turning = await pixels();
  expect(pixelDifference(turning, adjusted)).toBeGreaterThan(1);
  expect(pixelDifference(turning, fitted)).toBeGreaterThan(1);

  await globe.press('ArrowUp');
  await owner.clock.fastForward(1000);
  expect(pixelDifference(await pixels(), fitted)).toBeGreaterThan(1);
  await globe.press('Home');
  await owner.clock.fastForward(1000);
  expect(pixelDifference(await pixels(), fitted)).toBeLessThan(1);
});

test('vertical touch drags rotate the flight globe but only scroll the sheet outside it', async ({ owner }) => {
  await owner.emulateMedia({ reducedMotion: 'reduce' });
  await owner.setViewportSize({ width: 360, height: 600 });
  await addArrival(owner);
  await owner.getByRole('link', { name: 'Logbook' }).click();
  await arrival(owner).click();
  const globe = owner.getByRole('dialog').getByRole('img', { name: /World globe/ });
  await expect(globe).toBeInViewport({ ratio: 1 });
  const map = (await globe.boundingBox())!;
  const pixels = () => globe.evaluate(globePixels);

  const touch = await owner.context().newCDPSession(owner);
  const x = map.x + map.width / 2;
  const before = await pixels();
  await swipeUp(touch, x, map.y + map.height - 40);
  await expect.poll(pixels).not.toEqual(before);
  expect(await globe.boundingBox()).toEqual(map);
  await swipeUp(touch, x, map.y + map.height + 40);
  await expect.poll(async () => (await globe.boundingBox())!.y).toBeLessThan(map.y);
});

test('tablet panels leave room for the globe and switch directly to mobile', async ({ owner }) => {
  await addArrival(owner);
  const panel = owner.locator('.app-shell');
  const map = owner.locator('.tg-backdrop');
  const device = await owner.context().newCDPSession(owner);
  for (const [width, left, right] of [
    [768, 0, 0], [720, 0, 0], [720, 44, 0], [764, 44, 0],
    [764, 44, 44], [764, 0, 44], [719, 0, 0], [1024, 0, 0], [1920, 0, 0],
  ]) {
    await owner.setViewportSize({ width, height: 1024 });
    await device.send('Emulation.setSafeAreaInsetsOverride', { insets: { left, right } });
    await expect(panel).toHaveAttribute('data-layout', width - left - right < 720 ? 'mobile' : 'split');
    if (width - left - right < 720) {
      await expect(map).toHaveCount(0);
      await expect(panel).toHaveCSS('position', 'static');
    } else {
      await expect(map).toBeVisible();
      const box = (await panel.boundingBox())!;
      const globe = (await map.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(360);
      expect(box.width).toBeLessThanOrEqual(480);
      expect(box.x + box.width).toBeLessThan(globe.x);
      expect(box.x).toBeGreaterThanOrEqual(left);
      expect(globe.x + globe.width).toBeLessThanOrEqual(width - right);
      expect(globe.width).toBeGreaterThanOrEqual(320);
    }
    expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  }
});

test('Logbook records open the existing flight panel or phone sheet and preserve the chosen year', async ({ owner }) => {
  await addArrival(owner);
  await owner.getByRole('link', { name: 'Logbook' }).click();
  const period = owner.getByRole('combobox', { name: 'Statistics period' });
  await period.click();
  await owner.getByRole('option', { name: '2024' }).click();
  const record = owner.getByRole('button', { name: /Longest flight.*BA304/ });
  for (const width of [720, 320]) {
    await owner.setViewportSize({ width, height: 740 });
    await expect(owner.locator('.app-shell')).toHaveAttribute('data-layout', width === 720 ? 'split' : 'mobile');
    await expect(owner.getByRole('button', { name: 'Mar 2024: 1 flight' })).toBeVisible();
    await record.press('Enter');
    const detail = owner.getByRole(width === 720 ? 'region' : 'dialog', { name: /Flight details/ });
    await expect(detail.getByRole('heading', { name: /BA304/ })).toBeVisible();
    await owner.keyboard.press('Escape');
    await expect(record).toBeFocused();
    await expect(period).toHaveText('2024');
  }
});

test('wide details scroll independently from the trip globe and return to the same entry', async ({ owner }) => {
  await owner.setViewportSize({ width: 920, height: 560 });
  await addArrival(owner);
  await owner.getByRole('link', { name: 'Logbook' }).click();
  const entry = arrival(owner);
  await entry.focus();
  const before = await entry.boundingBox();
  await entry.press('Enter');
  const details = owner.getByRole('region', { name: 'Flight details' });
  const globe = owner.getByRole('img', { name: /World globe: LHR to CDG/ });
  await expect(globe).toBeInViewport({ ratio: 1 });
  await expect(owner.getByRole('dialog')).toHaveCount(0);
  const map = (await globe.boundingBox())!;
  const panel = (await details.boundingBox())!;
  expect(map).toEqual({ x: 0, y: 0, width: 920, height: 560 });
  await expect(owner.getByRole('button', { name: 'Fit routes' })).toBeInViewport();
  const close = details.getByRole('button', { name: 'Close', exact: true });
  const heading = await close.boundingBox();
  await expectClearOfBar(owner, details);
  expect((await details.boundingBox())!.y).toBeLessThan(panel.y);
  expect(await close.boundingBox()).toEqual(heading);
  expect(await globe.boundingBox()).toEqual(map);
  await close.click();
  await expect(entry).toBeFocused();
  expect(await entry.boundingBox()).toEqual(before);
});

test('flight details scroll under the pinned title while the globe zooms independently', async ({ owner }) => {
  await owner.emulateMedia({ reducedMotion: 'reduce' });
  await addArrival(owner);
  await owner.getByRole('link', { name: 'Logbook' }).click();
  const dialog = owner.getByRole('dialog', { name: 'Flight details' });
  const globe = dialog.getByRole('img', { name: /World globe: LHR to CDG/ });
  const fit = dialog.getByRole('button', { name: 'Fit routes' });
  const expand = dialog.getByRole('button', { name: 'Expand globe' });
  const close = dialog.getByRole('button', { name: 'Close', exact: true });
  const title = dialog.getByRole('heading', { name: /BA304/ });
  const route = dialog.getByRole('heading', { name: 'London to Paris' });
  const attach = dialog.getByRole('button', { name: 'Upload', exact: true });
  for (const [width, height] of [[320, 655], [365, 740], [719, 560], [700, 360]]) {
    await owner.setViewportSize({ width, height });
    await arrival(owner).click();
    await expect(globe).toBeInViewport({ ratio: 1 });
    const map = await globe.boundingBox();
    const sheet = (await dialog.boundingBox())!;
    expect(map).toMatchObject({ x: sheet.x, y: sheet.y, width: sheet.width });
    const expandBox = (await expand.boundingBox())!;
    const closeBox = await close.boundingBox();
    const fitBox = (await fit.boundingBox())!;
    expect(expandBox.x).toBe(fitBox.x);
    expect(expandBox.y + expandBox.height).toBeLessThan(fitBox.y);
    await expand.click({ trial: true });
    await close.click({ trial: true });
    await fit.click();
    const control = (await fit.boundingBox())!;
    const heading = await title.boundingBox();
    const start = (await route.boundingBox())!.y;
    await globe.hover();
    const fitted = await globe.evaluate(globePixels);
    const differenceFromFit = async () => pixelDifference(await globe.evaluate(globePixels), fitted);
    await owner.mouse.wheel(0, 120);
    await expect.poll(differenceFromFit).toBeGreaterThan(1);
    expect(await globe.boundingBox()).toEqual(map);
    await fit.click();
    await expect.poll(differenceFromFit).toBeLessThan(1);
    await route.hover();
    await owner.mouse.wheel(0, 120);
    await expect.poll(async () => (await globe.boundingBox())!.y).toBeLessThan(map!.y);
    await attach.scrollIntoViewIfNeeded();
    await expect(attach).toBeInViewport({ ratio: 1 });
    const distance = start - (await route.boundingBox())!.y;
    expect(distance).toBeGreaterThan(0);
    expect((await globe.boundingBox())!.y).toBeCloseTo(map!.y - distance, 0);
    expect((await fit.boundingBox())!.y).toBeCloseTo(control.y - distance, 0);
    expect((await expand.boundingBox())!.y).toBeCloseTo(expandBox.y - distance, 0);
    expect(await title.boundingBox()).toEqual(heading);
    expect(await close.boundingBox()).toEqual(closeBox);
    await close.click();
    await expect(dialog).toBeHidden();
  }
});

test('upcoming flights keep numbers intact and overnight times aligned', async ({ owner }) => {
  await expect(owner.getByRole('button', { name: 'Reset globe' })).toBeVisible();
  await importItinerary(owner);
  const globe = owner.getByRole('img', { name: /World globe: 4 airports/ });
  await expect(globe).toBeVisible();
  const backdrop = owner.getByRole('region', { name: 'Route map', exact: true });
  const home = backdrop.getByRole('button', { name: 'Fit routes' });
  await globe.press('ArrowRight');
  await globe.press('Tab');
  await expect(home).toBeFocused();
  await home.press('Enter');
  const expand = backdrop.getByRole('button', { name: 'Expand globe' });
  const expandBox = (await expand.boundingBox())!;
  const homeBox = (await home.boundingBox())!;
  expect(expandBox.x).toBe(homeBox.x);
  expect(expandBox.y + expandBox.height).toBeLessThan(homeBox.y);
  await expand.press('Enter');
  const expanded = owner.getByRole('dialog', { name: 'Expanded globe' });
  await expect(expanded.getByRole('img', { name: /World globe: 4 airports/ })).toBeFocused();
  await expect(expanded.getByRole('img')).toHaveJSProperty('clientWidth', owner.viewportSize()!.width);
  await expanded.getByRole('button', { name: 'Fit routes' }).click();
  await expanded.getByRole('button', { name: 'Collapse globe' }).click();
  await expect(expand).toBeFocused();
  const overnight = owner.getByRole('button', { name: /NH109/ });
  await expect(overnight.locator('sup')).toHaveText('+1');
  const row = owner.getByRole('button', { name: /KE717/ });
  await expect(row.getByRole('img', { name: 'Korean Air' })).toBeVisible();
  for (const width of [365, 971]) {
    await owner.setViewportSize({ width, height: 800 });
    const lines = await row.getByText('KE717', { exact: true }).evaluate(async (number) => {
      await document.fonts.ready;
      const range = document.createRange();
      range.selectNodeContents(number);
      return range.getClientRects().length;
    });
    expect(lines, `flight number at ${width}px`).toBe(1);
    await expect(globe).toBeInViewport();
    const [departure, arrival] = await overnight.locator('time').filter({ hasText: /\d\d:\d\d/ }).evaluateAll(
      times => times.map(time => {
        // Measure the clock digits, not the box containing the day offset.
        const range = document.createRange();
        range.selectNodeContents(time.firstChild!);
        return range.getBoundingClientRect().bottom;
      }),
    );
    expect(arrival, `arrival baseline at ${width}px`).toBeCloseTo(departure, 0);
  }
});

test('editing a flight places the airports side by side or stacks them at full width', async ({ owner }) => {
  await addArrival(owner);
  await owner.getByRole('link', { name: 'Logbook' }).click();
  await expect(owner.locator('.lb-entries li').getByRole('button')).toHaveCount(1);
  await arrival(owner).click();
  await owner.getByRole('button', { name: 'Edit flight' }).click();
  const editor = owner.getByRole('dialog', { name: 'Edit flight' });
  const airports = editor.getByRole('combobox', { name: /^(From|To)$/ });
  await expect(airports).toHaveCount(2);
  const positions = () => airports.evaluateAll(inputs => inputs.map(input => {
    const { left, right, top, bottom } = input.getBoundingClientRect();
    return { left, right, top, bottom };
  }));

  const [from, to] = await positions();
  expect(from.top).toBe(to.top);
  expect(from.right).toBeLessThan(to.left);

  await owner.setViewportSize({ width: 320, height: 780 });
  await expect(owner.locator('.app-shell')).toHaveAttribute('data-layout', 'mobile');
  await expect(airports.first()).toBeVisible();
  const [first, second] = await positions();
  expect(first.bottom).toBeLessThan(second.top);
  expect(first.left).toBe(second.left);
  expect(first.right).toBe(second.right);
});

test('an overnight flight compares gate and runway times against their own schedules', async ({ owner }) => {
  await owner.setViewportSize({ width: 360, height: 780 });
  await addArrival(owner);
  await owner.getByRole('link', { name: 'Logbook' }).click();
  await arrival(owner).click();
  const details = owner.getByRole('dialog', { name: 'Flight details' });
  await details.getByRole('button', { name: 'Edit flight' }).click();
  const editor = owner.getByRole('dialog', { name: 'Edit flight' });
  await editor.getByLabel('Departure time', { exact: true }).fill('22:45');
  await editor.getByLabel('Arrival time date').fill('2024-03-13');
  await editor.getByLabel('Arrival time', { exact: true }).fill('01:00');
  await editor.getByText('Actual times and runway events').click();
  await editor.getByLabel('Actual departure', { exact: true }).fill('23:05');
  await editor.getByLabel('Actual arrival', { exact: true }).fill('00:55');
  await editor.getByLabel('Scheduled takeoff', { exact: true }).fill('23:00');
  await editor.getByLabel('Takeoff', { exact: true }).fill('23:18');
  await editor.getByLabel('Scheduled landing', { exact: true }).fill('00:50');
  await editor.getByLabel('Landing', { exact: true }).fill('00:44');
  await editor.getByLabel('Seat', { exact: true }).fill('14A');
  await editor.getByLabel('Registration', { exact: true }).fill('G-EUOA');
  await editor.getByRole('button', { name: 'Save changes' }).click();
  await expect(details).toContainText('5m early');
  await details.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(arrival(owner)).toContainText('5m early');
  await arrival(owner).click();
  await expect(details.getByRole('img', { name: /World globe: LHR to CDG/ })).toBeInViewport();
  await expect(details).toContainText('20m late');
  await expect(details).toContainText('5m early');
  // London to Paris crosses both midnight and a time zone.
  await expect(details.getByText('50m', { exact: true })).toBeVisible();
  await expect(details.getByText('Tue, 12 Mar 2024', { exact: true })).toBeVisible();
  await expect(details.getByRole('heading', { name: 'British Airways', exact: true })).toBeVisible();
  await expect(details.getByText('14A', { exact: true })).toBeVisible();
  await expect(details.getByText('G-EUOA', { exact: true })).toBeVisible();
  const times = details.getByRole('article');
  await expect(times).not.toContainText('Mar 2024');
  await expect(times.locator('sup')).toHaveText('+1');
  await expect(times.getByText('18m late', { exact: true })).toBeVisible();
  await expect(times.getByText('6m early', { exact: true })).toBeVisible();
  await expect(times).not.toContainText('Scheduled');
  for (const [gate, runway] of [['23:05', '23:18'], ['00:55+1', '00:44']]) {
    const clock = times.getByText(gate, { exact: true });
    const event = times.getByText(runway);
    await expect(event).toBeVisible();
    const gateBox = (await clock.boundingBox())!;
    const eventBox = (await event.boundingBox())!;
    expect(eventBox.y).toBeGreaterThan(gateBox.y);
    expect(eventBox.x).toBeCloseTo(gateBox.x, 0);
  }
});

test('offline imports, reviews, rankings and entries expose the full local list', async ({ owner }) => {
  await owner.context().setOffline(true);
  const stops = ['CDG', 'ICN', 'HND', 'SFO', 'DUB', 'FRA', 'OSL'];
  const rows = Array.from({ length: 27 }, (_, i) =>
    `BA${100 + i},LHR,${stops[i % stops.length]},mine,2024-01-${String(i + 1).padStart(2, '0')},${i < 9 ? 'Canceled' : ''}`,
  );
  await owner.getByRole('link', { name: 'Settings' }).click();
  await owner.getByRole('button', { name: 'Import CSV' }).click();
  await owner.getByLabel('Choose a CSV file').setInputFiles({
    name: 'history.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from([
      'Flight Code,Departure Airport Code,Arrival Airport Code,Ownership,Flight Date,Status',
      ...rows,
    ].join('\n')),
  });
  const last = owner.getByRole('article', { name: 'CSV row 28' });
  await owner.getByRole('combobox', { name: 'Filter rows' }).click();
  await owner.getByRole('option', { name: /Needs review/ }).click();
  await expect(owner.getByText(/No unresolved rows/)).toBeVisible();
  await owner.getByRole('button', { name: 'Show all' }).click();
  await last.getByRole('button', { name: 'Edit row 28' }).click();
  await owner.getByLabel('Flight number', { exact: true }).fill('BA900');
  await owner.getByRole('combobox', { name: 'From', exact: true }).fill('Heathrow');
  await owner.getByRole('option', { name: /^LHR/ }).click();
  await expect(owner.getByText('Europe/London')).toBeVisible();
  await owner.getByRole('combobox', { name: 'Canceled' }).click();
  await owner.getByRole('option', { name: 'Yes' }).click();
  await owner.getByRole('button', { name: 'Apply to preview' }).click();
  await expect(last).toBeInViewport();
  await expect(last).toContainText('BA900');
  await expect(last).toContainText('Canceled');
  await owner.getByRole('button', { name: 'Review 27 flights' }).click();
  await owner.getByRole('checkbox', { name: /I flew/ }).check();
  await owner.getByRole('button', { name: 'Save 27 flights' }).click();
  await owner.getByRole('link', { name: 'Flights' }).click();
  await expect(owner.getByRole('button', { name: /BA100.*Canceled/ })).toBeVisible();
  await expect(owner.getByRole('button', { name: 'Reset globe' })).toBeVisible();

  await owner.getByRole('link', { name: 'Logbook' }).click();
  await expect(owner.getByRole('list', { name: 'Top routes' }).getByRole('listitem')).toHaveCount(stops.length);
  await expect(owner.getByRole('list', { name: 'Top airports' }).getByRole('listitem')).toHaveCount(stops.length + 1);
  const entries = owner.getByRole('region', { name: 'Logbook entries' });
  await expect(entries.getByRole('listitem')).toHaveCount(rows.length);
  await entries.getByRole('combobox', { name: 'Filter entries' }).click();
  await owner.getByRole('option', { name: 'Canceled' }).click();
  await expect(entries.getByRole('listitem')).toHaveCount(10);
  await expect(entries.getByRole('button', { name: /BA900.*Canceled/ })).toBeVisible();
  await entries.getByLabel('Search entries').fill('BA100');
  await expect(entries.getByRole('listitem')).toHaveCount(1);
  await expect(entries.getByRole('listitem')).toContainText('BA100');
});

test('a saved terminal overrides one estimate offline without turning the other into a booking', async ({ owner }) => {
  await importItinerary(owner);
  const card = owner.getByRole('article').filter({ hasText: 'KE84' });
  await expect(card.getByText('Terminal 1')).toBeVisible();
  await expect(card.getByText('Terminal 2')).toBeVisible();
  await expect(card.getByText('Gate unavailable')).toHaveCount(2);
  await card.getByRole('button', { name: /New York to Seoul/ }).click();
  const details = owner.getByRole('region', { name: 'Flight details' });
  await expect(details.getByTitle('Usual terminal')).toHaveText(['Terminal 1', 'Terminal 2']);
  await expect(details.getByText('Gate unavailable')).toHaveCount(2);
  await details.getByRole('button', { name: 'Edit flight' }).click();
  const editor = owner.getByRole('dialog', { name: 'Edit flight' });
  await expect(editor.getByLabel('Arrival terminal')).toHaveValue('');
  await editor.getByLabel('Departure terminal').fill('T7');
  await editor.getByLabel('Departure gate').fill('07b');
  await editor.getByLabel('Arrival gate').fill('A18');
  await editor.getByRole('button', { name: 'Save changes' }).click();
  await expect(details.getByText('Terminal 7')).toBeVisible();
  await expect(details).toContainText('Gate 07B');
  await owner.waitForFunction(() => !!navigator.serviceWorker.controller);
  await owner.context().setOffline(true);
  await owner.reload();
  await expect(details.getByTitle('Scheduled terminal')).toHaveText('Terminal 7');
  await expect(details.getByTitle('Usual terminal')).toHaveText('Terminal 2');
  await expect(details).toContainText('Gate 07B');
  await expect(details).toContainText('Gate A18');
  await expect(details.getByText('Gate unavailable')).toHaveCount(0);
  await details.getByRole('button', { name: 'Edit flight' }).click();
  await editor.getByRole('combobox', { name: 'From', exact: true }).fill('EWR');
  await expect(editor.getByLabel('Departure gate')).toHaveValue('');
  await expect(editor.getByLabel('Arrival gate')).toHaveValue('A18');
});

test('the saved logbook and flight details survive offline reloads', async ({ owner }) => {
  await addArrival(owner);
  await owner.getByRole('link', { name: 'Logbook' }).click();
  await expect(arrival(owner)).toBeVisible();
  await owner.waitForFunction(() => !!navigator.serviceWorker.controller);
  await owner.context().setOffline(true);
  await owner.reload();
  await currentPage(owner, 'Logbook');
  const offline = owner.getByRole('button', { name: /^Offline/ });
  await expect(offline).toBeVisible();
  await expect(offline).toHaveText('');
  await expect(arrival(owner).getByRole('img', { name: 'British Airways' })).toBeVisible();
  await arrival(owner).click();
  const details = owner.getByRole('region', { name: 'Flight details' });
  await expect(details).toBeVisible();
  await owner.reload();
  await expect(details).toContainText(privateNote);
});
