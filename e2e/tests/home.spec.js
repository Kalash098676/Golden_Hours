// A visitor compares two ways of handling one patient on the home page, without a login.

import { expect, test } from '@playwright/test';

for (const [name, viewport] of [['a computer', { width: 1280, height: 800 }], ['a phone', { width: 390, height: 844 }]]) {
  test(`the home page compares two ways for one patient on ${name}`, async ({ browser }) => {
    const page = await (await browser.newContext({ viewport, reducedMotion: 'reduce' })).newPage();
    page.on('pageerror', (error) => { throw error; });
    // Always the same patient. A random one is sometimes at a hospital with an ambulance: 0 seconds in any traffic.
    await page.addInitScript(() => { Math.random = () => 0.5; });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Every Second Matters. Every Location Counts.');
    await page.getByRole('button', { name: 'Generate an emergency' }).click();
    const result = page.locator('.trial-result');
    await expect(result).toContainText(/GoldenHour reaches this patient \d+ s (sooner|later)|equally fast/);

    // The same patient in heavy traffic takes longer.
    const usual = page.getByRole('region', { name: 'Usual way' });
    const reachedAfter = async () => (await usual.locator('dd').first().innerText()).split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
    const before = await reachedAfter();
    await page.getByRole('button', { name: 'Heavy' }).click();
    await expect.poll(reachedAfter).toBeGreaterThan(before);

    // The corner of the map has no roads. The last result stays.
    await page.locator('.trial-map canvas').click({ position: { x: 20, y: 20 } });
    await expect(page.getByRole('alert')).toContainText('Click closer to a street');
    await expect(result).not.toBeEmpty();
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
  });
}

test('the buttons of the first screen lead to the explanation and to the simulation', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Understand How It Works' }).click();
  await expect(page.locator('#how')).toBeInViewport();
  await page.locator('.hero').getByRole('link', { name: 'Explore Live Simulation' }).click();
  await expect(page.getByRole('button', { name: 'Explore on my own' })).toBeVisible();
});

test('a new hospital finds the registration on the login page', async ({ page }) => {
  await page.goto('/#/login');
  await page.getByRole('link', { name: 'Register here' }).click();
  await expect(page.getByRole('heading', { name: 'Register your hospital' })).toBeVisible();
});

test('the theme follows the device until a visitor chooses, and the choice stays', async ({ browser }) => {
  const page = await (await browser.newContext({ colorScheme: 'dark' })).newPage();
  page.on('pageerror', (error) => { throw error; });
  const html = page.locator('html');
  const background = () => page.locator('#why').evaluate((part) => getComputedStyle(part).backgroundColor);
  await page.goto('/');
  await expect(html).toHaveAttribute('data-theme', 'dark');
  const dark = await background();
  await page.getByRole('button', { name: 'Light theme' }).click();
  await expect(html).toHaveAttribute('data-theme', 'light');
  expect(await background()).not.toBe(dark);
  await page.goto('/#/login');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Dark theme' })).toBeVisible();
  await expect(html).toHaveAttribute('data-theme', 'light');
});

test('while scrolling, the small ambulances stay off the text and turn with their road', async ({ page }) => {
  await page.goto('/#/solution');
  const journey = page.locator('.journey');
  await journey.waitFor();
  const angles = new Set();
  for (const part of [0.15, 0.35, 0.55]) {
    await journey.evaluate((box, at) => window.scrollTo({ top: box.getBoundingClientRect().top + window.scrollY + box.offsetHeight * at - window.innerHeight * 0.6, behavior: 'instant' }), part);
    await page.waitForTimeout(700); // it drives there
    const [bar, small] = await Promise.all(['.home-bar', '.scroll-road svg'].map((name) => page.locator(name).boundingBox()));
    expect(small.y).toBeGreaterThanOrEqual(bar.y);
    expect(small.y + small.height).toBeLessThanOrEqual(bar.y + bar.height + 0.5);
    angles.add(await page.locator('.journey-ambulance').evaluate((car) => { const m = new DOMMatrix(getComputedStyle(car).transform); return Math.round((Math.atan2(m.b, m.a) * 180) / Math.PI); }));
  }
  expect(angles.size).toBeGreaterThan(1);
});
