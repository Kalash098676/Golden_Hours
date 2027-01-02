// The whole way of a hospital that joins, in the real app: from its registration to a patient of its own driver.

import { randomBytes } from 'node:crypto';
import { expect, test } from '@playwright/test';

/** Somewhere that nobody has prepared. The server builds its map from made-up streets, see fakeOsm.js, or from OpenStreetMap. */
const PLACE = { display_name: 'Test Road, Delhi', lat: '28.6139', lon: '77.2090' };
const PHONE = { width: 390, height: 844 };
const { E2E_ADMIN_PASSWORD, E2E_DRIVER_PASSWORD } = process.env;

/** Opens a page with its own login, like another person on another device. */
async function openAs(browser, options = {}) {
  const context = await browser.newContext({ viewport: { width: 1300, height: 850 }, ...options });
  const page = await context.newPage();
  page.on('pageerror', (error) => { throw error; });
  return page;
}

async function logIn(page, username, password) {
  await page.goto('/#/login');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
}

async function expectVisibleWithoutScrolling(page, button) {
  await expect(button).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
}

/** The login that is shown once after it was made. */
async function readNewLogin(page) {
  const box = page.locator('.new-password');
  await expect(box).toBeVisible();
  return { username: await box.locator('strong').innerText(), password: await box.locator('.password').innerText() };
}

test('the first setup button is visible on a phone without scrolling', async ({ browser }) => {
  const phone = await openAs(browser, { viewport: PHONE, isMobile: true, hasTouch: true });
  await logIn(phone, 'driver1', E2E_DRIVER_PASSWORD);
  await expectVisibleWithoutScrolling(phone, phone.getByRole('button', { name: 'Yes, this is my ambulance' }));
});

test('a hospital joins, and its driver changes how urgent a patient is', async ({ browser }) => {
  test.setTimeout(240_000);
  const name = `Test Hospital ${randomBytes(3).toString('hex')}`;
  const chosenPassword = randomBytes(12).toString('hex');
  const visitor = await openAs(browser);
  const admin = await openAs(browser);
  const hospital = await openAs(browser);
  const phone = await openAs(browser, { viewport: PHONE, isMobile: true, hasTouch: true });
  let account, driver;

  await test.step('register a hospital', async () => {
    await visitor.goto('/#/register');
    await visitor.getByRole('textbox', { name: 'Name' }).fill(name);
    // The test never asks the real search.
    await visitor.route('https://nominatim.openstreetmap.org/**', (route) => route.fulfill({ json: [PLACE], headers: { 'Access-Control-Allow-Origin': '*' } }));
    await visitor.getByLabel('Find your hospital').fill('Test Road, Delhi');
    await visitor.getByRole('button', { name: 'Search' }).click();
    await visitor.getByRole('button', { name: PLACE.display_name }).click();
    await visitor.getByLabel('Service radius').fill('1');
    await visitor.getByRole('button', { name: 'Choose on the map' }).click();
    await visitor.locator('.pick-map').click({ position: { x: 200, y: 110 } });
    await expect(visitor.getByText('Ambulance 1 waits at the place you chose')).toBeVisible();
    await visitor.getByLabel('trauma').check();
    await visitor.getByLabel('Choose a password').fill(chosenPassword);
    await visitor.getByRole('button', { name: 'Send for approval' }).click();
    await expect(visitor.getByRole('heading', { name: 'Waiting for approval' })).toBeVisible();
  });

  await test.step('approve it as an admin', async () => {
    await logIn(admin, 'admin', E2E_ADMIN_PASSWORD);
    await admin.getByRole('link', { name: 'Manage' }).click();
    await expect(admin.getByRole('tab', { name: 'Requests' })).toHaveAttribute('aria-selected', 'true');
    await admin.getByRole('listitem').filter({ hasText: name }).getByRole('button', { name: 'Approve' }).click();
    await expect(admin.getByText(`${name} approved.`)).toBeVisible();
    await admin.getByRole('tab', { name: 'Activity' }).click();
    await expect(admin.getByRole('listitem').filter({ hasText: `Approved ${name}` })).toContainText('admin');
    await visitor.getByRole('button', { name: 'Check now' }).click();
    await expect(visitor.getByRole('heading', { name: `${name} is approved` })).toBeVisible();
    await expect(visitor.getByRole('heading', { name: 'Ready' })).toBeVisible({ timeout: 90_000 });
    await expect(visitor.getByText(/traffic signals at \d+ junctions/)).toBeVisible();
    account = await visitor.locator('.big-name').innerText();
  });

  await test.step('add a driver as the hospital', async () => {
    await logIn(hospital, account, chosenPassword);
    await expect(hospital.getByRole('heading', { name })).toBeVisible();
    await expect(hospital.getByText('Nobody is on the way.')).toBeVisible();
    await hospital.getByLabel('New driver for').selectOption({ index: 1 });
    await hospital.getByRole('button', { name: 'Add driver' }).click();
    driver = await readNewLogin(hospital);
  });

  await test.step('set up the ambulance in demo mode and go on duty', async () => {
    await logIn(phone, driver.username, driver.password);
    const confirm = phone.getByRole('button', { name: 'Yes, this is my ambulance' });
    await expectVisibleWithoutScrolling(phone, confirm);
    await confirm.click();
    await phone.getByRole('button', { name: 'Use demo mode' }).click();
    await phone.getByRole('button', { name: 'Go on duty' }).click();
    await expect(phone.getByRole('heading', { name: 'You are on duty' })).toBeVisible();
    await expect(hospital.locator('.facts > div').filter({ hasText: 'Ambulances on duty' })).toContainText('1 of 1');
  });

  const patient = hospital.getByRole('row').filter({ hasText: 'set by the crew' });
  const alert = hospital.getByRole('alert').filter({ hasText: 'New critical patient' });

  await test.step('start a found patient as critical, with a reason', async () => {
    await phone.getByRole('button', { name: 'Start a trip for a patient' }).click();
    await phone.getByLabel('What happened?').selectOption('accident');
    await phone.getByRole('button', { name: 'Critical' }).click();
    await expect(phone.getByText('Why is the patient critical?')).toBeVisible();
    await phone.getByRole('button', { name: 'Heavy bleeding' }).click();

    await expect(phone.getByRole('heading', { name: 'Traffic signals: Full green corridor' })).toBeVisible();
    await expect(patient).toContainText('Accident');
    await expect(patient).toContainText('Critical');
    await expect(alert).toBeVisible();
  });

  await test.step('change the patient to normal', async () => {
    await phone.getByRole('button', { name: 'Normal' }).click();
    await expect(phone.getByRole('heading', { name: 'Traffic signals: No priority' })).toBeVisible();
    await expect(patient).toContainText('Normal');
    await expect(patient).not.toContainText('Critical');
    await expect(alert).toBeHidden();
  });

  await test.step('both decisions are saved', async () => {
    await expect(async () => {
      await hospital.reload();
      await expect(hospital.getByText('Changed from critical to normal')).toBeVisible({ timeout: 3000 });
    }).toPass();
    await expect(hospital.getByText('Found on the way, critical: heavy bleeding')).toBeVisible();
    await expect(hospital.getByText('Chose critical for 1 of 1 assessed patient')).toBeVisible();
  });

  await test.step('the patient arrives, and the hospital sees it', async () => {
    await admin.reload(); // the list of areas has the new one now
    await admin.getByLabel('Area').selectOption(name);
    await admin.getByRole('link', { name: 'Live map' }).click();
    await admin.getByRole('button', { name: '10x' }).click();
    await expect(phone.getByText('No job right now.')).toBeVisible({ timeout: 60_000 });
    await admin.getByRole('button', { name: '1x', exact: true }).click();
    await hospital.reload();
    await expect(hospital.locator('section').filter({ has: hospital.getByRole('heading', { name: 'Arrived patients' }) }).getByRole('row').nth(1)).toContainText('Accident');
    await admin.getByRole('link', { name: 'Manage' }).click();
  });

  await test.step('a patient books with the link of the hospital, and follows the ambulance', async () => {
    const link = await hospital.locator('.booking-address').innerText();
    const caller = await openAs(browser, { viewport: PHONE, isMobile: true, hasTouch: true });
    await caller.goto(link);
    await expect(caller.getByText('This is a demo. In a real emergency call 112 or 108.')).toBeInViewport({ ratio: 1 });
    await expect(caller.getByRole('heading', { name: `Ambulance of ${name}` })).toBeVisible();
    const map = caller.locator('.pick-map');
    await map.scrollIntoViewIfNeeded();
    const { width, height } = await map.boundingBox();
    await map.click({ position: { x: width - 12, y: height - 40 } }); // outside the circle
    await expect(caller.getByText('This place is outside the area of this hospital.')).toBeVisible();
    await expect(caller.getByRole('button', { name: 'Request ambulance (demo)' })).toBeDisabled();
    await map.click({ position: { x: width / 2 + 50, y: height / 2 + 40 } });
    await caller.getByLabel('Kind of emergency').selectOption('accident');
    for (const question of ['unconscious', 'not breathing', 'chest pain']) await caller.getByRole('group', { name: question }).getByLabel('No').check();
    await caller.getByRole('group', { name: 'bleeding heavily' }).getByLabel('Yes').check();
    await expect(caller.getByText('Critical: heavy bleeding.')).toBeVisible();
    await caller.getByLabel('Your phone number').fill('98765 43210');
    await caller.getByRole('button', { name: 'Request ambulance (demo)' }).click();

    await expect(caller.getByRole('heading', { name: 'The ambulance is on its way to you' })).toBeVisible();
    await expect(caller.getByText(/km by road/)).toBeVisible();
    await expect(caller.getByText('SIMULATED', { exact: true })).toBeVisible();
    await expect(caller.getByText('Times are estimated, without live traffic.')).toBeVisible();
    await expect(phone.getByRole('link', { name: '9876543210' })).toBeVisible();
    await expect(phone.getByRole('heading', { name: 'Signals ahead Simulated' })).toBeVisible();
    await expect(hospital.locator('.trip-card')).toContainText('To the hospital');
    await expect(hospital.locator('.trip-card')).toContainText('Simulated');
    await expect(hospital.locator('.hospital-map .route-next')).toHaveCount(1);

    await admin.getByRole('link', { name: 'Live map' }).click();
    await admin.getByRole('button', { name: '10x' }).click();
    await expect(caller.getByRole('heading', { name: 'This link has ended' })).toBeVisible({ timeout: 60_000 });
    await admin.getByRole('button', { name: '1x', exact: true }).click();
    await admin.getByRole('link', { name: 'Manage' }).click();
  });

  await test.step('a new password from the admin ends the old login', async () => {
    await admin.getByRole('tab', { name: 'Hospitals' }).click();
    const row = admin.getByRole('listitem').filter({ hasText: name });
    await row.getByRole('button', { name: 'Reset password' }).click();
    await row.getByRole('button', { name: 'Yes, reset password' }).click();
    const login = await readNewLogin(admin);
    expect(login.username).toBe(account);
    await expect(hospital.getByRole('heading', { name: 'Log in to the simulator' })).toBeVisible();
    await logIn(hospital, login.username, login.password);
    await expect(hospital.getByRole('heading', { name })).toBeVisible();
  });
});
