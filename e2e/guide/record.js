// Films the video guide of the website in the real app: npm run guide
// Storage is in memory and the ports are not those of "npm run dev", so no real data can appear or change.
// "npm run guide -- 1" films only the first group of chapters again, "2" only the second.

import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { GROUPS } from './chapters.js';
import { film, openPage, wait } from './recorder.js';

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));
const FRONTEND = path('../../frontend');
const VIDEOS = path('../../frontend/public/guide/');
const DATA = path('../../frontend/src/data/guide.json');
const VITE = path('../../frontend/node_modules/vite/bin/vite.js');

async function answers(url) {
  for (let i = 0; i < 120; i++) {
    if (await fetch(url).then(({ ok }) => ok, () => false)) return;
    await wait(500);
  }
  throw new Error(`${url} did not start`);
}

/** Films the chapters of one group one after the other, with their own server and website. */
async function filmGroup(browser, chapters, index) {
  const [backend, site] = [`http://127.0.0.1:${4110 + index}`, `http://localhost:${5184 + index}`];
  const admin = { password: randomBytes(12).toString('hex') };
  const env = {
    ...process.env, E2E_MONGODB_URI: '', PORT: String(4110 + index), ALLOWED_ORIGINS: site, BACKEND_URL: backend,
    E2E_ADMIN_PASSWORD: admin.password, E2E_DRIVER_PASSWORD: randomBytes(12).toString('hex'),
  };
  const start = (args, cwd) => spawn(process.execPath, args, { cwd, env, stdio: ['ignore', 'ignore', 'inherit'] });
  const servers = [start([path('../backend.js')], path('..')), start([VITE, 'preview', '--port', String(5184 + index), '--strictPort', '--bypass-lock'], FRONTEND)]; // the lock allows only one preview, but each group needs its own

  /** Changes the simulation from behind the camera. */
  let token;
  async function api(method, address, body) {
    const response = await fetch(`${backend}/api${address}`, {
      method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    });
    if (!response.ok) throw new Error(`${address}: ${await response.text()}`);
    return response.json();
  }

  try {
    await Promise.all([answers(`${backend}/api/health`), answers(site)]);
    ({ token } = await api('POST', '/auth/login', { username: 'admin', password: admin.password }));
    const story = {}; // what later chapters need from earlier ones
    const filmed = [];
    for (const { run, ...chapter } of chapters) {
      const page = await openPage(browser, site);
      let camera;
      try {
        await run({ page, story, admin, api, camera: async () => (camera = await film(page)) });
      } catch (error) {
        await page.screenshot({ path: path(`../test-results/guide-${chapter.key}.png`) });
        throw new Error(`Chapter "${chapter.key}" failed`, { cause: error });
      }
      await page.screenshot({ path: `${VIDEOS}${chapter.key}.jpg`, type: 'jpeg', quality: 80 });
      filmed.push({ ...chapter, ...await camera.stop(`${VIDEOS}${chapter.key}.webm`) });
      await page.context().close();
      console.log(`${chapter.key}: ${filmed.at(-1).seconds} s, ${filmed.at(-1).steps.length} steps`);
    }
    return filmed;
  } finally {
    for (const server of servers) server.kill();
  }
}

if (spawnSync(process.execPath, [VITE, 'build', '--logLevel', 'warn'], { cwd: FRONTEND, stdio: 'inherit' }).status !== 0) throw new Error('The website could not be built');
mkdirSync(VIDEOS, { recursive: true });
mkdirSync(path('../test-results'), { recursive: true });
const only = process.argv[2] && Number(process.argv[2]) - 1;
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const filmed = await Promise.all(GROUPS.map((chapters, index) => {
    if (only === undefined || only === index) return filmGroup(browser, chapters, index);
    const old = JSON.parse(readFileSync(DATA, 'utf8'));
    return chapters.map(({ key }) => old.find((chapter) => chapter.key === key));
  }));
  writeFileSync(DATA, `${JSON.stringify(filmed.flat(), null, 2)}\n`);
} finally {
  await browser.close();
}
