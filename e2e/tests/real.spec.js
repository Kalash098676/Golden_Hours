// The complete server with FLEET_MODE=real, once sending crews and once only watching. Patients, places, phones and
// trackers are made up, and the database is on this computer. Without E2E_MONGODB_URI there is no such server.

import { randomBytes } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { codeAt } from '../../backend/src/auth/twoFactor.js';
import { distanceMeters } from '../../backend/src/core/geo.js';
import { traccarMessage } from '../../backend/scripts/fakeTracker.js';
import { FLEETS, TRACKER_SECRET } from '../fleets.js';

const { E2E_ADMIN_PASSWORD, E2E_MONGODB_URI } = process.env;
const PASSWORD = randomBytes(12).toString('hex');
const CENTRE = [12.9735, 77.6413];

test.skip(!E2E_MONGODB_URI, 'needs a MongoDB on this computer');

/** An admin with the second login step, and a hospital with one ambulance near the middle of the map. */
async function setUp(request, { port }) {
  const api = `http://127.0.0.1:${port}/api`;
  const as = (token) => async (method, path, data) => {
    const answer = await request.fetch(`${api}${path}`, { method, data, headers: token ? { Authorization: `Bearer ${token}` } : {} });
    expect(answer.ok(), `${method} ${path}: ${await answer.text()}`).toBe(true);
    return answer.status() === 204 ? null : answer.json();
  };
  const visitor = as(null);
  /** The first login of somebody who sees patients: connects an app. The next code is for a login on a page, each counts once. */
  const secure = async (username, password) => {
    const first = await visitor('POST', '/auth/login', { username, password });
    expect(first.user.mustSetUp).toBe(true);
    const { secret } = await as(first.token)('POST', '/auth/two-factor/start', {});
    const step = Math.floor(Date.now() / 30_000);
    const { token } = await as(first.token)('POST', '/auth/two-factor/confirm', { code: codeAt(secret, step) });
    return { send: as(token), nextCode: () => codeAt(secret, step + 1) };
  };
  const { send: admin, nextCode } = await secure('admin', E2E_ADMIN_PASSWORD);

  const places = (await visitor('GET', '/registrations/places')).map(({ position }) => position).sort((a, b) => distanceMeters(a, CENTRE) - distanceMeters(b, CENTRE));
  const home = places.at(-1); // far away, so that nobody arrives by chance
  await visitor('POST', '/registrations', { name: 'FAKE Test Hospital', position: home, specialties: ['cardiac', 'general'], totalBeds: 5, ambulances: [home], password: PASSWORD });
  const [{ id }] = await admin('GET', '/registrations');
  await admin('POST', `/registrations/${id}/approve`, {});
  const hospitalUser = (await admin('GET', '/users')).find(({ role, disabled }) => role === 'hospital' && !disabled);
  const { send: hospital, nextCode: nextHospitalCode } = await secure(hospitalUser.username, PASSWORD);
  const [ambulance] = (await hospital('GET', '/hospital')).ambulances;
  return { api, admin, hospital, hospitalUser, ambulance, home, nextCode, nextHospitalCode };
}

async function openAs(browser, site, options = {}) {
  const page = await (await browser.newContext({ baseURL: site, viewport: { width: 1300, height: 900 }, ...options })).newPage();
  page.on('pageerror', (error) => { throw error; });
  return page;
}

async function logIn(page, username, password, code) {
  await page.goto('/#/login');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  if (!code) return;
  await page.getByLabel('Code from your app').fill(code());
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
}

async function addCall(page, button) {
  await page.getByRole('button', { name: 'Add at map centre' }).click();
  const form = page.locator('.map-form');
  await form.getByLabel('Type').selectOption({ label: 'Cardiac' });
  await form.getByLabel('Severity').selectOption({ label: 'Critical' });
  await form.getByRole('button', { name: button }).click();
}

/** A phone at a place. It moves a few centimetres, as a real one does, until something has happened. */
async function stayUntil(phone, [latitude, longitude], happened) {
  let i = 0;
  await expect(async () => {
    await phone.context().setGeolocation({ latitude: latitude + (i++ % 2) * 1e-6, longitude, accuracy: 5 });
    await happened();
  }).toPass({ intervals: [1000], timeout: 40_000 });
}

test('real crews: two login steps, a call that a crew accepts, a hospital that agrees, no network for a moment, and arrival', async ({ browser, request }) => {
  test.setTimeout(180_000); // a phone needs three good places for each step
  const { site } = FLEETS.send;
  const { admin, hospital, hospitalUser, ambulance, home, nextCode } = await setUp(request, FLEETS.send);
  await admin('POST', `/ambulances/${ambulance.id}/level`, { level: 'BASIC' });
  const driver = await hospital('POST', '/hospital/drivers', { ambulanceId: ambulance.id });

  const desk = await openAs(browser, site);
  await logIn(desk, 'admin', E2E_ADMIN_PASSWORD, nextCode);
  await expect(desk.getByRole('button', { name: 'Add at map centre' })).toBeEnabled();

  // The hospital has lost the phone with its codes: an admin resets the step, and the next login connects a new app.
  await desk.goto(`${site}/#/manage`);
  await desk.getByRole('tab', { name: 'Users' }).click();
  const row = desk.getByRole('listitem').filter({ hasText: hospitalUser.username });
  await expect(row.getByRole('button', { name: 'Disable' })).toHaveCount(0);
  await row.getByRole('button', { name: 'Reset second step' }).click();
  await row.getByRole('button', { name: 'Yes, reset second step' }).click();
  await expect(row.getByRole('button', { name: 'Reset second step' })).toHaveCount(0);
  await desk.goto(`${site}/#/live`);

  const ward = await openAs(browser, site);
  await logIn(ward, hospitalUser.username, PASSWORD);
  await ward.getByRole('button', { name: 'Show the key' }).click();
  const key = (await ward.locator('p.password').textContent()).replaceAll(' ', '');
  await ward.getByLabel('Code from your app').fill(codeAt(key, Math.floor(Date.now() / 30_000)));
  await ward.getByRole('button', { name: 'Turn on' }).click();
  await ward.getByLabel('Beds free for new patients').fill('3');
  await ward.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(ward.getByText('Nobody is on the way.')).toBeVisible();
  await ward.goto(`${site}/#/manage`);
  await expect(ward.getByRole('heading', { name: 'Your login cannot open this page' })).toBeVisible();
  await ward.getByRole('button', { name: 'Open "Our hospital"' }).click();

  const phone = await openAs(browser, site, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, permissions: ['geolocation'], geolocation: { latitude: home[0], longitude: home[1], accuracy: 5 } });
  await logIn(phone, driver.username, driver.password);
  await phone.getByRole('button', { name: 'Yes, this is my ambulance' }).click();
  await phone.getByRole('button', { name: "Use this phone's GPS" }).click();
  await phone.getByRole('button', { name: 'Go on duty' }).click();
  await expect(phone.getByText('No job right now.')).toBeVisible();

  await addCall(desk, 'Send ambulance');
  const card = desk.locator('.call').first();
  await expect(card.getByText('Waiting for the crew to accept.')).toBeVisible();
  await expect(card.getByText('only basic life support')).toBeVisible();
  await expect(desk.getByText(/green corridor/i)).toHaveCount(0); // no signal is ours

  await phone.getByRole('button', { name: 'We are going' }).click();
  await expect(card.getByText(`Accepted by ${driver.username}`)).toBeVisible();
  await ward.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect(card.getByText(/accepted/i).last()).toBeVisible();

  const [{ position: patient }] = await admin('GET', '/emergencies?limit=1');
  await stayUntil(phone, patient, () => expect(phone.getByRole('button', { name: 'Leaving for the hospital' })).toBeVisible({ timeout: 900 }));

  await phone.context().setOffline(true);
  await phone.getByRole('button', { name: 'Leaving for the hospital' }).click();
  await expect(phone.getByText('One entry waits on this phone.')).toBeVisible();
  await phone.context().setOffline(false);
  const newest = async () => (await admin('GET', '/emergencies?limit=1'))[0];
  await expect.poll(async () => (await newest()).status, { timeout: 30_000 }).toBe('TO_HOSPITAL');

  await stayUntil(phone, home, () => expect(phone.getByText('No job right now.')).toBeVisible({ timeout: 900 }));
  await expect.poll(async () => (await newest()).status).toBe('COMPLETED');
  const { times } = await newest();
  const order = [times.created, times.assigned, times.atPatient, times.leftScene, times.atHospital];
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(Math.abs(times.created * 1000 - Date.now())).toBeLessThan(120_000); // real time, not the clock of a simulation
  await expect(desk.getByText('Recently completed')).toBeVisible();
});

test('shadow mode: nothing leaves, the suggestion comes after the decision, and the report counts it', async ({ browser, request }) => {
  const { site, port } = FLEETS.shadow;
  const { api, admin, hospital, hospitalUser, ambulance, home, nextCode, nextHospitalCode } = await setUp(request, FLEETS.shadow);
  await hospital('POST', '/hospital/beds', { freeBeds: 3 });
  await admin('POST', `/ambulances/${ambulance.id}/tracker`, { trackerId: 'FAKE-1' });
  const track = () => request.post(`http://127.0.0.1:${port}/api/tracker/positions`, {
    headers: { Authorization: `Bearer ${TRACKER_SECRET}` }, data: traccarMessage({ trackerId: 'FAKE-1', position: home, at: Date.now() }),
  });
  await expect(async () => {
    expect((await track()).ok()).toBe(true);
    await admin('POST', `/ambulances/${ambulance.id}/duty`, { onDuty: true });
  }).toPass({ intervals: [1000], timeout: 20_000 });

  const driver = await hospital('POST', '/hospital/drivers', { ambulanceId: ambulance.id });
  const refused = await request.post(`${api}/auth/login`, { data: driver });
  expect([refused.status(), (await refused.json()).error.code]).toEqual([403, 'SHADOW_MODE']);

  const desk = await openAs(browser, site);
  await logIn(desk, 'admin', E2E_ADMIN_PASSWORD, nextCode);
  await expect(desk.getByText('Shadow mode: GoldenHour only watches.')).toBeVisible();
  await track();
  await addCall(desk, 'Record call');
  const card = desk.locator('.call').first();
  await expect(card.getByText('Ambulance not recorded yet')).toBeVisible();
  await expect(card.getByText('GoldenHour would')).toHaveCount(0);
  expect(JSON.stringify(await admin('GET', '/emergencies?limit=1'))).not.toContain('suggestion');

  await card.getByLabel('Which ambulance did you send?').selectOption({ label: ambulance.code });
  await card.getByRole('button', { name: 'Record' }).click();
  await expect(card.getByText('GoldenHour would have chosen the same ambulance.')).toBeVisible();

  const ward = await openAs(browser, site);
  await logIn(ward, hospitalUser.username, PASSWORD, nextHospitalCode);
  await expect(ward.getByRole('heading', { name: 'FAKE Test Hospital' })).toBeVisible();
  await expect(ward.getByRole('button', { name: 'Accept', exact: true })).toHaveCount(0);

  await desk.goto(`${site}/#/analytics`);
  await expect(desk.getByRole('heading', { name: 'By urgency' })).toBeVisible();
  await expect(desk.getByRole('row', { name: /Critical.*100% \(of 1, too few\)/ })).toBeVisible();
});
