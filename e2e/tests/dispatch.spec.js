// A dispatcher changes who goes to a patient, and cancels a call.

import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const { E2E_ADMIN_PASSWORD, E2E_DRIVER_PASSWORD } = process.env;
const API = `${process.env.E2E_BACKEND ?? 'http://127.0.0.1:4100'}/api`;
const read = (file) => JSON.parse(readFileSync(new URL(`../../backend/data/${file}`, import.meta.url), 'utf8'));

const { nodes } = read('graph.json');
const { hospitals } = read('hospitals.json');
// The place that is farthest from every hospital, so more than 500 m from the one that will be chosen.
const nearest = ({ lat, lon }) => Math.min(...hospitals.map(({ position }) => Math.hypot(position[0] - lat, position[1] - lon)));
const farthest = nodes.reduce((best, node) => (nearest(node) > nearest(best) ? node : best));
const farAway = [farthest.lat, farthest.lon];

/** Calls the server as an admin, for what the test only needs as a starting point. */
async function asAdmin(request) {
  const { token } = await (await request.post(`${API}/auth/login`, { data: { username: 'admin', password: E2E_ADMIN_PASSWORD } })).json();
  return async (path, data) => {
    const answer = await request.post(`${API}${path}`, { data, headers: { Authorization: `Bearer ${token}` } });
    expect(answer.ok(), await answer.text()).toBe(true);
    return answer.json();
  };
}

async function logIn(browser, username, password, options = {}) {
  const page = await (await browser.newContext({ viewport: { width: 1300, height: 900 }, ...options })).newPage();
  page.on('pageerror', (error) => { throw error; });
  await page.goto('/#/login');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  return page;
}

// First, while every ambulance is still free. The tests share one simulation.
test('a driver with a phone finishes the steps with one tap, and is warned about a jam', async ({ browser, request }) => {
  const send = await asAdmin(request);
  const phone = await logIn(browser, 'driver2', E2E_DRIVER_PASSWORD, {
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, permissions: ['geolocation'], geolocation: { latitude: farAway[0], longitude: farAway[1] },
  });
  await phone.getByRole('button', { name: 'Yes, this is my ambulance' }).click();
  await phone.getByRole('button', { name: "Use this phone's GPS" }).click();
  await phone.getByRole('button', { name: 'Go on duty' }).click();
  await phone.getByRole('button', { name: 'Start a trip for a patient' }).click();
  await phone.getByLabel('What happened?').selectOption('other');
  await phone.getByRole('button', { name: 'Normal' }).click();
  await send('/traffic/congestion', { position: farAway, radiusMeters: 500, multiplier: 3, durationMinutes: 5 });
  await phone.getByRole('button', { name: 'Leaving for the hospital' }).click();
  await expect(phone.getByText('Traffic jam ahead.')).toBeVisible();
  const arrived = phone.getByRole('button', { name: 'Arrived at the hospital' });
  await arrived.click();
  await expect(phone.getByText('still more than 500 metres away')).toBeVisible();

  // 200 m away is near enough for the button, but too far for the phone to notice it by itself.
  const card = await phone.locator('.cards').first().innerText();
  const { position: [latitude, longitude] } = hospitals.find(({ name }) => card.includes(name));
  await phone.context().setGeolocation({ latitude: latitude + 0.0018, longitude });
  await expect(async () => {
    await arrived.click({ timeout: 1000 });
    await expect(phone.getByText('No job right now.')).toBeVisible({ timeout: 1500 }); // the button hides before the server has agreed
  }).toPass({ timeout: 20_000 });
  await phone.getByRole('button', { name: 'Go off duty' }).click();
  await expect(phone.getByRole('button', { name: 'Go on duty' })).toBeVisible();
});

test('when a phone goes silent with a patient, a dispatcher closes the trip by hand', async ({ browser }) => {
  const phone = await logIn(browser, 'driver3', E2E_DRIVER_PASSWORD, { permissions: ['geolocation'], geolocation: { latitude: farAway[0], longitude: farAway[1] } });
  await phone.getByRole('button', { name: 'Yes, this is my ambulance' }).click();
  await phone.getByRole('button', { name: "Use this phone's GPS" }).click();
  await phone.getByRole('button', { name: 'Go on duty' }).click();
  await phone.getByRole('button', { name: 'Start a trip for a patient' }).click();
  await phone.getByLabel('What happened?').selectOption('other');
  await phone.getByRole('button', { name: 'Normal' }).click();
  await expect(phone.getByRole('button', { name: 'Leaving for the hospital' })).toBeVisible();

  const page = await logIn(browser, 'admin', E2E_ADMIN_PASSWORD);
  const close = page.getByRole('button', { name: 'Close this trip' });
  await expect(page.getByRole('heading', { name: 'Emergencies' })).toBeVisible();
  await expect(close).toBeHidden();
  await phone.context().close(); // the phone breaks
  await expect(close).toBeVisible({ timeout: 45_000 });
  await close.click();
  await page.getByRole('button', { name: 'Another vehicle took over' }).click();
  await expect(page.getByRole('heading', { name: 'Ended without confirmation' })).toBeVisible();
  await expect(page.getByText('Closed by admin: Another vehicle took over')).toBeVisible();
  await expect(close).toBeHidden();
  await page.reload();
  await expect(page.getByText('Closed by admin: Another vehicle took over')).toBeVisible();
});

test('an admin adds a dispatcher, who sends another ambulance and cancels the call', async ({ browser, request }) => {
  const send = await asAdmin(request);
  const admin = await logIn(browser, 'admin', E2E_ADMIN_PASSWORD);
  await admin.getByRole('link', { name: /Manage/ }).click();
  await expect(admin.getByText('Free ambulances')).toBeVisible();
  await admin.getByRole('tab', { name: 'Users' }).click();
  await admin.getByRole('button', { name: 'Add dispatcher' }).click();
  const box = admin.locator('.new-password');
  const [username, password] = [await box.locator('strong').innerText(), await box.locator('.password').innerText()];

  const page = await logIn(browser, username, password);
  await send('/emergencies', { type: 'other', severity: 3, position: farAway });
  const card = page.locator('.cards > li').filter({ has: page.getByRole('button', { name: 'Cancel call' }) }).first();
  await card.getByRole('button', { name: 'Change ambulance' }).click();
  const sendOther = card.getByRole('button', { name: /^Send AMB/ }).first();
  const code = (await sendOther.innerText()).replace('Send ', '');
  await sendOther.click();
  await expect(card.locator('.options')).toBeHidden();
  await expect(card.getByText(code)).toBeVisible();
  await card.getByRole('button', { name: 'Cancel call' }).click();
  await card.getByRole('button', { name: 'Reported twice' }).click();
  await expect(page.getByText(/^Cancelled:/)).toBeVisible();

  // Disabling the login ends the open page at once.
  await admin.getByRole('button', { name: 'Done' }).click();
  const row = admin.locator('.rows li').filter({ hasText: username });
  await row.getByRole('button', { name: 'Disable' }).click();
  await row.getByRole('button', { name: 'Yes, disable' }).click();
  await expect(page.getByLabel('Username')).toBeVisible();
});

test('a dispatcher compares routes on the map and chooses another one', async ({ browser, request }) => {
  const send = await asAdmin(request);
  const page = await logIn(browser, 'admin', E2E_ADMIN_PASSWORD);
  const other = page.getByRole('button', { name: 'Use route 2' });
  // Not every trip has a second sensible route, so places all over the map are tried.
  let chosen = false;
  for (let i = 0; i < 12 && !chosen; i++) {
    const { lat, lon } = nodes[Math.floor((i * nodes.length) / 12)];
    const { id } = await send('/emergencies', { type: 'other', severity: 3, position: [lat, lon] });
    chosen = await page.getByRole('button', { name: 'Compare routes' }).first().click({ timeout: 4000 })
      .then(() => other.click({ timeout: 2500 })).then(() => true, () => false);
    if (!chosen) await send(`/emergencies/${id}/cancel`, { reason: 'not_needed' }).catch(() => {}); // it may have arrived already
  }
  expect(chosen).toBe(true);
  await expect(page.locator('.routes')).toBeHidden();
  await expect(page.locator('.compare-line')).toHaveCount(0);

  await page.getByRole('tab', { name: 'Signals' }).click();
  await expect(page.getByText('Not connected. That needs approval')).toBeVisible();
});
