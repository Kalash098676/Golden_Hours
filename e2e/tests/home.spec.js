// A visitor compares two ways of handling one patient on the home page, without a login.

import { expect, test } from '@playwright/test';

for (const [name, viewport] of [['a computer', { width: 1280, height: 800 }], ['a phone', { width: 390, height: 844 }]]) {
  test(`the home page compares two ways for one patient on ${name}`, async ({ browser }) => {
    const page = await (await browser.newContext({ viewport, reducedMotion: 'reduce' })).newPage();
    page.on('pageerror', (error) => { throw error; });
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

test('the login page says how each role gets an account', async ({ page }) => {
  await page.goto('/#/login');
  const help = page.getByRole('region', { name: 'Need an account?' });
  for (const role of ['Hospitals', 'Drivers', 'Dispatchers']) await expect(help).toContainText(role);
  await help.getByRole('link', { name: 'Register a hospital' }).click();
  await expect(page.getByRole('heading', { name: 'Register your hospital' })).toBeVisible();
});
