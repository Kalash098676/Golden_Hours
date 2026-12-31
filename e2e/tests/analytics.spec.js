// The report about saved trips: numbers, filters and both downloads.

import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

test('a finished trip is in the report, the filters and both downloads', async ({ page, request }) => {
  await page.goto('/#/login');
  await page.getByLabel('Username').fill('admin');
  await page.getByLabel('Password', { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page.getByRole('button', { name: '10x' })).toBeEnabled();

  // A stroke right at a hospital that treats it, and as fast as possible.
  const token = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }).match(/eyJ[\w-]+\.[\w-]+\.[\w-]+/)[0]);
  const call = async (method, path, data) => {
    const answer = await request.fetch(`${process.env.E2E_BACKEND ?? 'http://127.0.0.1:4100'}/api${path}`, { method, data, headers: { Authorization: `Bearer ${token}` } });
    expect(answer.ok(), await answer.text()).toBe(true);
    return answer.json();
  };
  const { hospitals } = JSON.parse(readFileSync(new URL('../../backend/data/hospitals.json', import.meta.url), 'utf8'));
  await call('PATCH', '/simulation', { speed: 10 });
  await call('POST', '/emergencies', { type: 'stroke', severity: 1, position: hospitals.find(({ specialties }) => specialties.includes('stroke')).position });
  await expect.poll(async () => (await call('GET', '/analytics/report?type=stroke')).completed, { timeout: 60_000 }).toBeGreaterThan(0);
  await call('PATCH', '/simulation', { speed: 1 });

  await page.getByRole('link', { name: 'Analytics' }).click();
  const report = page.getByRole('region', { name: 'Saved trips' });
  const tile = (name) => report.locator('.tiles > div').filter({ has: page.getByText(name, { exact: true }) }).locator('dd').first();
  await report.getByRole('combobox', { name: 'Type' }).selectOption('stroke');
  await expect(tile('Median response')).toHaveText(/^\d+:\d\d$/);
  await expect(tile('Calls')).toHaveText(/^[1-9]/);

  const save = async (name) => {
    const [file] = await Promise.all([page.waitForEvent('download'), report.getByRole('button', { name }).click()]);
    return { name: file.suggestedFilename(), content: readFileSync(await file.path(), 'latin1') };
  };
  const csv = await save('Download CSV');
  expect(csv.name).toMatch(/^goldenhour-report-.*\.csv$/);
  const [, ...rows] = csv.content.trimEnd().split('\r\n');
  expect(rows.length).toBeGreaterThan(0);
  for (const row of rows) expect(row).toMatch(/,Stroke,.*,simulated$/);
  const pdf = await save('Download PDF');
  expect(pdf.name).toMatch(/\.pdf$/);
  expect(pdf.content).toMatch(/^%PDF-1\.4/);
  expect(pdf.content).toContain('All trips are simulated');

  await report.getByRole('combobox', { name: 'Time' }).selectOption('custom');
  await expect(report.getByText('Choose the first and the last day.')).toBeVisible();
  await report.getByLabel('From').fill('2020-01-01');
  await report.getByLabel('To').fill('2020-01-02');
  await expect(report.getByText(/^No trips for/)).toBeVisible();
  await expect(report.getByRole('button', { name: 'Download CSV' })).toBeDisabled();
});
