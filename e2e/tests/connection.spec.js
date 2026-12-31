// The live map loses its connection, says so, and catches up afterwards.

import { expect, test } from '@playwright/test';

const API = `${process.env.E2E_BACKEND ?? 'http://127.0.0.1:4100'}/api`;

test('the live map says that it is offline, and shows what it missed after connecting again', async ({ page, request }) => {
  page.on('pageerror', (error) => { throw error; });
  let down = false;
  let current;
  await page.routeWebSocket(/\/ws$/, (socket) => {
    if (down) { socket.close(); return; }
    current = socket;
    socket.connectToServer();
  });
  await page.goto('/#/login');
  await page.getByLabel('Username').fill('admin');
  await page.getByLabel('Password', { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  const status = page.locator('.status');
  await expect(status).toContainText('Live');

  down = true;
  await current.close();
  await expect(status).toContainText('Offline, retrying');

  // A traffic jam starts while the page cannot hear about it.
  const { token } = await (await request.post(`${API}/auth/login`, { data: { username: 'admin', password: process.env.E2E_ADMIN_PASSWORD } })).json();
  const headers = { Authorization: `Bearer ${token}` };
  const jam = await (await request.post(`${API}/traffic/congestion`, { headers, data: { position: [12.9784, 77.6408], radiusMeters: 300, multiplier: 4, durationMinutes: 5 } })).json();
  const missed = page.waitForEvent('websocket');
  down = false;
  await missed;
  await expect(status).toContainText('Live');
  await page.getByRole('tab', { name: 'Traffic' }).click();
  await expect(page.getByRole('tabpanel')).toContainText('4x slower');
  expect((await request.delete(`${API}/traffic/congestion/${jam.id}`, { headers })).status()).toBe(204);
});

test('a disabled dispatcher is asked to log in again, even if the host loses the close code', async ({ page, request }) => {
  const { token } = await (await request.post(`${API}/auth/login`, { data: { username: 'admin', password: process.env.E2E_ADMIN_PASSWORD } })).json();
  const headers = { Authorization: `Bearer ${token}` };
  const { username, password } = await (await request.post(`${API}/users`, { headers, data: {} })).json();
  const { id } = (await (await request.get(`${API}/users`, { headers })).json()).find((user) => user.username === username);

  await page.routeWebSocket(/\/ws$/, (socket) => {
    socket.connectToServer().onClose(() => {}); // like a host that does not pass it on
  });
  await page.goto('/#/login');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page.locator('.status')).toContainText('Live');
  expect((await request.patch(`${API}/users/${id}`, { headers, data: { disabled: true } })).status()).toBe(204);
  await expect(page.getByText('Your login has expired. Please log in again.')).toBeVisible();
});
