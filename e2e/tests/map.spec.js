// The map of the public demo and of the staff: filters, groups, expected calls and the trip panel.

import { expect, test } from '@playwright/test';

const openKey = (page) => page.getByText('Map key and filters').click();
const layer = (page, name) => page.getByRole('checkbox', { name });

for (const [device, viewport] of [['a computer', { width: 1280, height: 900 }], ['a phone', { width: 390, height: 844 }]]) {
  test(`the demo map on ${device}: filter, group, expected calls and trip panel`, async ({ browser }) => {
    const page = await browser.newPage({ viewport });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('/#/demo');
    await page.getByRole('button', { name: 'Explore on my own' }).click();
    await page.getByRole('button', { name: 'Pause' }).click();
    const map = page.locator('.map');
    // Each ambulance has its own marker or is counted in a group.
    await expect(async () => {
      const inGroups = (await map.locator('.group-ambulances').allInnerTexts()).reduce((sum, count) => sum + Number(count), 0);
      expect(await map.locator('.ambulance-marker').count() + inGroups).toBe(6);
    }).toPass();

    // Zoomed out, a junction is one symbol. Its lights come when there is room.
    await expect(map.locator('.signal-symbol').first()).toBeVisible();
    await expect(map.locator('.signal-light:not(.held)').first()).toBeHidden();
    await expect(async () => {
      await page.getByRole('button', { name: 'Zoom in' }).click();
      await expect(map.locator('.signal-symbol').first()).toBeHidden({ timeout: 700 });
    }).toPass();
    await expect(map.locator('.signal-light').first()).toBeVisible();
    await expect(map.locator('.signal-symbol').first()).toBeHidden();
    await page.getByRole('button', { name: 'Show the whole city' }).click();

    await openKey(page);
    await layer(page, 'Hospital, click for beds').uncheck();
    await expect(map.locator('.hospital-marker')).toHaveCount(0);
    await expect(page.getByText('(1 hidden)')).toBeVisible();
    await layer(page, 'Hospital, click for beds').check();
    await expect(map.locator('.hospital-marker')).toHaveCount(5);
    await layer(page, 'Where calls are expected').check();
    await expect(page.getByText(/^About [\d.]+ calls an hour from 8:00 to 12:00/)).toBeVisible();
    await expect(map.locator('.expected-label')).toHaveText(['1', '2', '3']);
    await layer(page, 'Where calls are expected').uncheck();
    await expect(map.locator('.expected-label')).toHaveCount(0);
    await openKey(page);

    // Two patients at one place are one marker with a number.
    await page.getByRole('tab', { name: 'Dispatch' }).click();
    for (let i = 0; i < 2; i++) {
      await page.getByRole('button', { name: 'Add at map centre' }).click();
      await page.getByRole('button', { name: 'Send ambulance' }).click();
      await expect(page.getByRole('button', { name: 'Send ambulance' })).toBeHidden();
    }
    await expect(map.locator('.group-patients')).toHaveText('2');
    await expect(map.locator('.emergency-marker')).toHaveCount(0);

    // The panel follows the trip of the ambulance that was clicked.
    await page.getByRole('button', { name: 'Resume' }).click();
    await page.getByRole('button', { name: '1x', exact: true }).click();
    const busy = map.locator('.ambulance-marker.busy').first();
    await expect(busy.locator('.marker-eta')).toHaveText(/^\d+:\d\d$/);
    await page.getByRole('button', { name: 'Show the whole city' }).click();
    await busy.dispatchEvent('click'); // it moves, so a click with the mouse could miss it
    const trip = page.locator('.route-card');
    await expect(trip).toContainText('Drives to');
    await expect(trip).toContainText(/\d+:\d\d \d+\.\d km left/);
    await trip.getByRole('button', { name: 'Close and stop following' }).click();
    await expect(trip).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  });
}

test('the staff map shows where calls are expected', async ({ page }) => {
  await page.goto('/#/login');
  await page.getByLabel('Username').fill('admin');
  await page.getByLabel('Password', { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await openKey(page);
  await layer(page, 'Where calls are expected').check();
  await expect(page.locator('.expected-label')).toHaveCount(3);
  await page.locator('.fleet button').first().click();
  await expect(page.locator('.route-card')).toContainText('SIMULATED'); // never called live
});

test('search, own place, ruler and a background that does not load', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, geolocation: { latitude: 13.05, longitude: 77.6, accuracy: 20 }, permissions: ['geolocation'] });
  const page = await context.newPage();
  await page.route('https://tile.openstreetmap.org/**', (route) => route.abort());
  await page.goto('/#/login');
  await page.getByLabel('Username').fill('admin');
  await page.getByLabel('Password', { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page.getByText('The background map does not load.')).toBeVisible();

  const search = page.getByRole('searchbox', { name: 'Search the map' });
  await search.fill('sujatha');
  await page.getByRole('button', { name: 'Sujatha Hospital Hospital' }).click();
  await expect(page.locator('.found-place')).toBeVisible();
  await search.fill('Eiffel Tower');
  await expect(page.getByText('Nothing found.')).toBeVisible();
  await page.getByRole('button', { name: 'Clear the search' }).click();
  await expect(page.locator('.found-place')).toHaveCount(0);

  const sent = [];
  page.on('request', (request) => { if (request.url().includes('/api/')) sent.push(`${request.url()} ${request.postData()}`); });
  await page.getByRole('button', { name: 'My location' }).click();
  await expect(page.getByText('outside the area with our roads')).toBeVisible();
  await expect(page.locator('.map .own-place')).toBeVisible();
  expect(sent.filter((text) => text.includes('13.05'))).toEqual([]); // the server never hears it
  await context.clearPermissions();
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(page.locator('.map .own-place')).toHaveCount(0);

  await page.getByRole('button', { name: 'All vehicles' }).click();
  await page.getByRole('button', { name: 'Measure' }).click();
  await expect(async () => { // the map takes no clicks while it flies
    await page.locator('.map').click({ position: { x: 300, y: 400 } });
    await page.locator('.map').click({ position: { x: 420, y: 480 } });
    await expect(page.getByText('in a straight line, not along roads')).toBeVisible({ timeout: 700 });
  }).toPass();
  await expect(page.getByRole('button', { name: 'Send ambulance' })).toBeHidden(); // measuring creates no call
  await context.close();
});

test('a critical call asks the simulated signals, and the page says that they are simulated', async ({ page }) => {
  await page.goto('/#/login');
  await page.getByLabel('Username').fill('admin');
  await page.getByLabel('Password', { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await page.getByRole('button', { name: 'Add at map centre' }).click();
  await page.getByRole('button', { name: 'Send ambulance' }).click();
  await page.getByRole('button', { name: '5x', exact: true }).click();
  await page.getByRole('tab', { name: 'Signals' }).click();
  await expect(page.getByText('SIMULATION MODE')).toBeVisible();
  await expect(page.getByText(/PRIORITY REQUEST SENT|REQUEST ACKNOWLEDGED|PRIORITY APPROVED|GREEN PRIORITY ACTIVE/).first()).toBeVisible({ timeout: 40_000 });
  await page.getByRole('button', { name: 'Pause' }).click(); // so that the request stays
  await page.getByRole('button', { name: 'Cancel request' }).first().click();
  await expect(page.getByText('REQUEST CANCELLED').first()).toBeVisible();
  await page.getByRole('button', { name: 'Resume' }).click();
  await page.getByRole('button', { name: '1x', exact: true }).click(); // the tests share one simulation
});

test('a wrong place is corrected without a new call', async ({ page }) => {
  await page.goto('/#/demo');
  await page.getByRole('button', { name: 'Explore on my own' }).click();
  await page.getByRole('tab', { name: 'Dispatch' }).click();
  await page.getByRole('button', { name: 'Add at map centre' }).click();
  await page.getByRole('button', { name: 'Send ambulance' }).click();
  await expect(page.locator('.route-arrow').first()).toBeAttached();
  const marker = page.locator('.map .emergency-marker');
  await page.getByRole('button', { name: 'Correct location' }).click();
  await expect(page.getByText('Click the right place of the patient')).toBeVisible();
  const map = await page.locator('.map').boundingBox();
  await expect(async () => {
    await page.mouse.click(map.x + map.width * 0.6, map.y + map.height * 0.35);
    await page.getByRole('button', { name: 'Move the call here' }).click({ timeout: 700 });
  }).toPass();
  await expect(page.getByText('Location of the patient corrected')).toBeVisible();
  await expect(marker).toHaveCount(1);
  await expect(page.locator('.call')).toHaveCount(1);
});
