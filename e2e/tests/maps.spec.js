// OpenStreetMap refuses our server. Then the page "Manage" downloads the roads and the server builds the map from them.

import { expect, test } from '@playwright/test';
import { fakeOsm, MUMBAI } from '../../backend/test/fakeOsm.js';

const { E2E_ADMIN_PASSWORD } = process.env;
const NAME = 'Refused Hospital'; // memoryServer.js refuses every download in Mumbai

// The complete server would ask the real OpenStreetMap.
test.skip(Boolean(process.env.E2E_MONGODB_URI), 'needs the server with storage in memory');

test('a map that the server cannot download is built by the browser of an admin', async ({ browser, request }) => {
  const body = { name: NAME, position: MUMBAI, specialties: ['general'], totalBeds: 10, ambulances: [MUMBAI], password: 'only for the test', radiusKm: 1 };
  const registered = await request.post('/api/registrations', { data: body });
  expect(registered.status()).toBe(201);
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(`/#/register/${(await registered.json()).code}`);
  await expect(visitor.getByRole('heading', { name: 'Waiting for approval' })).toBeVisible();

  const admin = await (await browser.newContext()).newPage();
  const osm = fakeOsm();
  const asked = [];
  let isBusy = true;
  const allow = { 'Access-Control-Allow-Origin': '*' };
  const answer = (isDown) => async (route) => {
    asked.push(new URL(route.request().url()).host);
    if (isDown || isBusy) return route.fulfill({ status: 429, headers: allow });
    const response = await osm.ask('', { body: new URLSearchParams(route.request().postData()) });
    return route.fulfill({ body: await response.text(), contentType: 'application/json', headers: allow });
  };
  await admin.route('https://overpass-api.de/**', answer(true));
  await admin.route('https://overpass.kumi.systems/**', answer(false));
  await admin.goto('/#/login');
  await admin.getByLabel('Username').fill('admin');
  await admin.getByLabel('Password', { exact: true }).fill(E2E_ADMIN_PASSWORD);
  await admin.getByRole('button', { name: 'Log in' }).click();
  await admin.getByRole('link', { name: 'Manage' }).click();
  await admin.getByRole('tab', { name: 'Requests' }).click();
  await admin.getByRole('listitem').filter({ hasText: NAME }).getByRole('button', { name: 'Approve' }).click();

  // It starts by itself. Both servers are busy, so the page says so and does not ask again.
  await expect(admin.getByRole('alert')).toContainText('overpass.kumi.systems: too many requests', { timeout: 30_000 });
  await admin.getByRole('tab', { name: 'Areas' }).click();
  const row = admin.getByRole('listitem').filter({ hasText: NAME });
  await expect(row).toContainText('Your browser can download them');
  await expect(admin.getByText('1 map is not ready yet.')).toBeVisible();
  await expect(admin.getByRole('tab', { name: 'Areas' })).toContainText('1');
  await visitor.getByRole('button', { name: 'Check now' }).click();
  await expect(visitor.getByRole('heading', { name: 'Your map is waiting for an administrator' })).toBeVisible();
  expect(asked).toEqual(['overpass-api.de', 'overpass.kumi.systems']);

  // A new visit tries once more.
  isBusy = false;
  await admin.reload();
  await expect(admin.getByText(`The map of ${NAME} is ready`)).toBeVisible({ timeout: 30_000 });
  await admin.getByRole('tab', { name: 'Areas' }).click();
  await expect(row).toContainText('Ready');
  await expect(row.getByRole('button', { name: 'Build map now' })).toHaveCount(0);
  await expect(visitor.getByRole('heading', { name: 'Ready' })).toBeVisible({ timeout: 40_000 });
  expect(asked).toHaveLength(4);
});
