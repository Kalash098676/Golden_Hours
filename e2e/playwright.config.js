import { randomBytes } from 'node:crypto';
import { defineConfig } from '@playwright/test';
import { FLEETS } from './fleets.js';

// Not the ports of "npm run dev", so the test can never reach a server that uses the real database.
// Several runs can work side by side with different files: each needs its own E2E_SLOT (0, 10, 20, ...) and a site that is
// built already (E2E_BUILT=1).
const SLOT = Number(process.env.E2E_SLOT ?? 0);
const BACKEND_PORT = 4100 + SLOT;
const SITE = `http://localhost:${5174 + SLOT}`;
process.env.E2E_BACKEND ??= `http://127.0.0.1:${BACKEND_PORT}`;

// New passwords for every run. The test itself runs in other processes, which inherit them.
for (const name of ['E2E_ADMIN_PASSWORD', 'E2E_DRIVER_PASSWORD']) process.env[name] ??= randomBytes(12).toString('hex');

/** The complete servers for real ambulances. They need a MongoDB, and show the site that was built for the first one. Vite allows that only with --bypass-lock. */
const realServers = Object.entries(process.env.E2E_MONGODB_URI ? FLEETS : {}).flatMap(([fleet, { port, site }]) => [
  { command: 'node backend.js', url: `http://127.0.0.1:${port}/api/health`, env: { E2E_FLEET: fleet, PORT: String(port), ALLOWED_ORIGINS: site } },
  { command: `npx vite preview --port ${new URL(site).port} --strictPort --bypass-lock`, cwd: '../frontend', url: site, env: { BACKEND_URL: `http://127.0.0.1:${port}` } },
]);

export default defineConfig({
  testDir: 'tests',
  timeout: 90_000,
  expect: { timeout: 15_000 }, // the hospital page asks for news every 3 seconds
  workers: 1, // the tests share one simulation
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [['list'], ['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: SITE,
    channel: 'chrome', // the installed Chrome, also on GitHub, so nothing has to be downloaded
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'node backend.js',
      url: `http://127.0.0.1:${BACKEND_PORT}/api/health`,
      env: { PORT: String(BACKEND_PORT), ALLOWED_ORIGINS: SITE },
      stdout: 'pipe',
    },
    {
      command: `${process.env.E2E_BUILT ? '' : 'npx vite build && '}npx vite preview --port ${5174 + SLOT} --strictPort${SLOT ? ' --bypass-lock' : ''}`,
      cwd: '../frontend',
      url: SITE,
      env: { BACKEND_URL: `http://127.0.0.1:${BACKEND_PORT}` },
    },
    ...realServers,
  ],
});
