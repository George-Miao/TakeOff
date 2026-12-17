import { expect, type Page } from '@playwright/test';
import { addArrival, addButton, arrival, privateNote, signIn, test } from './fixtures';

async function currentPage(page: Page, name: string) {
  await expect(page).toHaveURL(`/${name.toLowerCase()}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName(name);
  const main = page.getByRole('navigation', { name: 'Main' });
  await expect(main.getByRole('link', { name })).toHaveAttribute('aria-current', 'page');
}

test('sign-in preserves a direct link, and Back and Forward restore the active page', async ({ page, password }) => {
  await page.goto('/settings');
  await signIn(page, 'incorrect password');
  await expect(page.getByRole('alert')).toHaveText('Incorrect owner password.');
  await signIn(page, password);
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

test('the editor keeps its header while scrolling and dismisses only on an outside click', async ({ owner }) => {
  await owner.setViewportSize({ width: 390, height: 680 });
  const trigger = addButton(owner);
  await trigger.click();
  const editor = owner.getByRole('dialog', { name: 'Add flight' });
  await editor.getByRole('button', { name: 'Manual' }).click();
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

test('a saved flight opens over Logbook and its direct link works on a new device', async ({ owner, page, password }) => {
  await addArrival(owner);
  await owner.getByRole('link', { name: 'Logbook' }).click();
  await arrival(owner).click();
  const details = owner.getByRole('dialog', { name: 'Flight details' });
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

  await page.goto(link);
  await signIn(page, password);
  await expect(page.getByRole('dialog', { name: 'Flight details' })).toContainText(privateNote);
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await currentPage(page, 'Flights');

  await page.goto(link);
  await page.getByRole('button', { name: 'Edit flight' }).click();
  await page.getByRole('button', { name: 'Delete flight' }).click();
  await page.getByRole('button', { name: 'Confirm deletion' }).click();
  await currentPage(page, 'Flights');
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

test('public tabs show all shared trips and an aggregate logbook without owner controls', async ({ owner, page }) => {
  await importItinerary(owner);
  await owner.getByRole('article').getByText('10:30', { exact: true }).click();
  const detail = owner.getByRole('dialog', { name: 'Flight details' });
  await detail.getByRole('button', { name: 'Edit trip' }).click();
  const editor = owner.getByRole('dialog', { name: 'Edit trip' });
  await editor.getByRole('button', { name: 'Join trip' }).click();
  await editor.getByRole('button', { name: 'Save trip' }).click();
  await expect(detail).toContainText('Trip · 2 flights');
  await owner.keyboard.press('Escape');
  await owner.getByRole('link', { name: 'Settings' }).click();
  const trips = owner.getByRole('switch', { name: /^Show trips/ });
  const stats = owner.getByRole('switch', { name: /^Show statistics/ });
  await trips.click();
  await expect(trips).toBeChecked();
  await stats.click();
  await expect(stats).toBeChecked();

  const response = page.waitForResponse('**/api/profile');
  await page.goto('/profile');
  expect(await (await response).text()).not.toMatch(/KE84|KE717|NH109|BA304|tripId/);
  const routes = page.getByRole('region', { name: 'Upcoming routes' });
  await expect(routes).toContainText('3 flights');
  await expect(routes.getByRole('img', { name: /World globe/ })).toBeVisible();
  await expect(page.getByRole('article')).toContainText('Korean Air');
  await expect(page.getByText('1h 45m at ICN')).toBeVisible();
  await expect(page.getByText('NRT', { exact: true })).toBeVisible();
  await expect(page.getByText('HND', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Add flight|Refresh|Edit|New York/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Settings' })).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('link', { name: 'Logbook' }).click();
  await expect(page).toHaveURL(/\/profile\/logbook$/);
  const period = page.getByRole('combobox', { name: 'Statistics period' });
  await expect(period).toHaveText('Lifetime');
  expect((await page.reload())?.headers()['cache-control']).toContain('no-store');
  await period.click();
  await expect(page.getByRole('option', { name: '2099' })).toHaveCount(0);
  await page.getByRole('option', { name: '2024' }).click();
  await expect(page.getByRole('region', { name: 'Flight map and totals' })).toContainText('2024');
  await expect(page.getByRole('heading', { name: /Top routes/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Entries/ })).toHaveCount(0);
  await expect(page.getByRole('main')).not.toContainText('ICN');
  await page.getByRole('link', { name: 'Flights' }).click();
  await expect(page.getByRole('article')).toContainText('Seoul');

  await stats.click();
  await expect(stats).not.toBeChecked();
  await page.goto('/profile/logbook');
  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await expect(page.getByRole('article')).toContainText('Seoul');
});

test('the next trip opens from its times or keyboard without making the detail card editable on click', async ({ owner }) => {
  await importItinerary(owner);
  const card = owner.getByRole('article').filter({ hasText: 'KE84' });
  const route = card.getByRole('button', { name: /New York to Seoul/ });
  const dialog = owner.getByRole('dialog', { name: 'Flight details' });
  await card.getByText('10:30', { exact: true }).click();
  await expect(owner).toHaveURL(/\/flights\/[^/?#]+$/);
  await expect(dialog).toContainText('KE84');
  await expect(dialog.getByRole('img', { name: /World globe: JFK to ICN/ })).toBeInViewport();
  await expect(dialog.getByText('15h 45m', { exact: true })).toBeVisible();
  await dialog.getByRole('article').getByText('10:30', { exact: true }).click();
  await expect(dialog).toBeVisible();
  await owner.keyboard.press('Escape');
  await expect(route).toBeFocused();
  await owner.keyboard.press('Enter');
  const edit = dialog.getByRole('button', { name: 'Edit flight' });
  await expect(edit).toBeVisible();
  const link = owner.url();
  await edit.click();
  const flight = owner.getByRole('dialog', { name: 'Edit flight' });
  await expect(flight.getByLabel('Flight number')).toHaveValue('KE84');
  await expect(flight.getByRole('combobox', { name: 'Group flights' })).toHaveCount(0);
  await flight.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(owner).toHaveURL(link);
  await expect(edit).toBeFocused();

  await dialog.getByRole('button', { name: 'Edit trip' }).click();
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
  await expect(dialog).toContainText('Trip · 2 flights');
  await expect(dialog).toContainText('Muted');
  await owner.setViewportSize({ width: 390, height: 800 });
  const connection = dialog.getByRole('button', { name: /KE717/ });
  await connection.scrollIntoViewIfNeeded();
  await expect(connection).toBeInViewport();
  const sheet = (await dialog.boundingBox())!;
  for (const row of [dialog.getByRole('article'), connection]) {
    const box = (await row.boundingBox())!;
    expect(box.x).toBeCloseTo(sheet.x, 0);
    expect(box.x + box.width).toBeCloseTo(sheet.x + sheet.width, 0);
  }
  await expect(edit).toBeInViewport({ ratio: 1 });
  await edit.click();
  await flight.getByLabel('Seat', { exact: true }).fill('14A');
  await flight.getByRole('button', { name: 'Save changes' }).click();
  await expect(dialog.getByText('14A')).toBeVisible();
  await expect(dialog).toContainText('Muted');
  await expect(connection).toBeVisible();
});

test('mobile maps pin at the top while the next section scrolls over them', async ({ owner }) => {
  await owner.emulateMedia({ reducedMotion: 'reduce' });
  await owner.setViewportSize({ width: 365, height: 740 });
  await importItinerary(owner);
  for (const name of ['Upcoming routes', 'Flight map and totals']) {
    if (name === 'Flight map and totals') await owner.getByRole('link', { name: 'Logbook' }).click();
    const panel = owner.getByRole('region', { name });
    await expect(panel).toBeVisible();
    await expect(owner.getByRole('banner')).toHaveCount(0);
    expect(await panel.boundingBox()).toMatchObject({ x: 0, y: 0, width: 365 });
    await expect(addButton(owner)).toBeInViewport();
    await expect(owner.getByRole('button', { name: /Refresh now/ })).toBeInViewport();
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

test('flight details scroll the globe and map controls under the pinned flight title', async ({ owner }) => {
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
  const attach = dialog.getByRole('button', { name: 'Attach GPX or KML' });
  for (const [width, height] of [[320, 655], [365, 740], [920, 560], [700, 360]]) {
    await owner.setViewportSize({ width, height });
    await arrival(owner).click();
    await expect(globe).toBeInViewport({ ratio: 1 });
    const map = await globe.boundingBox();
    const sheet = (await dialog.boundingBox())!;
    expect(map).toMatchObject({ x: sheet.x, y: sheet.y, width: sheet.width });
    const expandBox = (await expand.boundingBox())!;
    const closeBox = (await close.boundingBox())!;
    expect(expandBox.x + expandBox.width).toBeLessThanOrEqual(closeBox.x);
    expect(expandBox.y).toBeCloseTo(closeBox.y, 0);
    await expand.click({ trial: true });
    await close.click({ trial: true });
    await fit.click();
    const control = (await fit.boundingBox())!;
    const heading = await title.boundingBox();
    const start = (await route.boundingBox())!.y;
    await globe.hover();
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
  const upcoming = owner.getByRole('region', { name: 'Upcoming routes' });
  const home = upcoming.getByRole('button', { name: 'Fit routes' });
  await globe.press('ArrowRight');
  await globe.press('Tab');
  await expect(home).toBeFocused();
  await home.press('Enter');
  const expand = upcoming.getByRole('button', { name: 'Expand globe' });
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
  await owner.getByRole('button', { name: /^Edit BA304/ }).click();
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
  const [first, second] = await positions();
  expect(first.bottom).toBeLessThan(second.top);
  expect(first.left).toBe(second.left);
  expect(first.right).toBe(second.right);
});

test('an overnight flight compares each local gate time against its own schedule', async ({ owner }) => {
  await owner.setViewportSize({ width: 360, height: 780 });
  await addArrival(owner);
  await owner.getByRole('link', { name: 'Logbook' }).click();
  await expect(owner.getByRole('button', { name: /^Edit BA304/ })).toBeHidden();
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
  await expect(details.getByText('Wed, 13 Mar 2024', { exact: true })).toBeVisible();
  await expect(details.getByRole('heading', { name: 'British Airways', exact: true })).toBeVisible();
  await expect(details.getByText('14A', { exact: true })).toBeVisible();
  await expect(details.getByText('G-EUOA', { exact: true })).toBeVisible();
  const times = details.getByRole('article');
  await expect(times.getByText('Scheduled 23:00')).toBeVisible();
  for (const [gate, runway] of [['23:05', '23:18'], ['00:55', '00:44']]) {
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

test('the saved logbook and flight details survive offline reloads', async ({ owner }) => {
  await addArrival(owner);
  await owner.getByRole('link', { name: 'Logbook' }).click();
  await expect(arrival(owner)).toBeVisible();
  await owner.waitForFunction(() => !!navigator.serviceWorker.controller);
  await owner.context().setOffline(true);
  await owner.reload();
  await currentPage(owner, 'Logbook');
  await expect(owner.getByRole('button', { name: /^Offline/ })).toBeVisible();
  await expect(arrival(owner).getByRole('img', { name: 'British Airways' })).toBeVisible();
  await arrival(owner).click();
  const details = owner.getByRole('dialog', { name: 'Flight details' });
  await expect(details).toBeVisible();
  await owner.reload();
  await expect(details).toContainText(privateNote);
});
