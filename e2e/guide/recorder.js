// Films a page: an animated cursor, one entry per step, and a WebM video at the end.

import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const SIZE = { width: 1280, height: 720 };
const FPS = 25;
const MOVE_MS = 650;

export const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** Runs in the page. Playwright's mouse is invisible, so this draws one that only the video needs. */
function drawCursor() {
  if (window.top !== window) return;
  const start = () => {
    const cursor = document.createElement('div');
    cursor.innerHTML = '<svg width="30" height="30" viewBox="0 0 24 24"><path d="M4 2l15 11.5-6.8.9L15.6 22l-3 1.3-3.3-7.6L4 20z" fill="#fff" stroke="#05070d" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    cursor.style.cssText = 'position:fixed;z-index:99999;left:0;top:0;pointer-events:none;filter:drop-shadow(0 2px 5px #000a)';
    document.documentElement.append(cursor);
    const at = JSON.parse(sessionStorage.getItem('guide-cursor') ?? '[640,400]');
    cursor.style.transform = `translate(${at[0]}px, ${at[1]}px)`;
    window.guideCursor = {
      move(x, y, ms) {
        sessionStorage.setItem('guide-cursor', JSON.stringify([x, y]));
        cursor.style.transition = `transform ${ms}ms cubic-bezier(.4,0,.2,1)`;
        cursor.style.transform = `translate(${x}px, ${y}px)`;
      },
      click(x, y) {
        const ring = document.createElement('div');
        ring.style.cssText = `position:fixed;z-index:99998;left:${x - 24}px;top:${y - 24}px;width:48px;height:48px;border-radius:50%;border:4px solid #38f2a5;background:#38f2a544;pointer-events:none`;
        document.documentElement.append(ring);
        ring.animate([{ transform: 'scale(.3)', opacity: 1 }, { transform: 'scale(1.3)', opacity: 0 }], { duration: 650, easing: 'ease-out' }).onfinish = () => ring.remove();
      },
    };
  };
  if (document.documentElement) start();
  else document.addEventListener('DOMContentLoaded', start);
}

/** The encoder that Playwright installs for its own videos. */
function findEncoder() {
  const folder = process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), {
    win32: 'AppData/Local/ms-playwright', darwin: 'Library/Caches/ms-playwright', linux: '.cache/ms-playwright',
  }[process.platform]);
  const version = readdirSync(folder).filter((name) => name.startsWith('ffmpeg-')).sort().at(-1);
  if (!version) throw new Error('Run "npx playwright install ffmpeg" first');
  return join(folder, version, readdirSync(join(folder, version)).find((name) => name.startsWith('ffmpeg')));
}

/** Frames arrive only when the picture changes, so each one is repeated until the next. */
async function encode(frames, seconds, file) {
  const encoder = spawn(findEncoder(), [
    '-loglevel', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS), '-i', 'pipe:0',
    '-c:v', 'libvpx-vp9', '-crf', '36', '-b:v', '0', '-g', String(FPS * 2), '-deadline', 'good', '-cpu-used', '3', '-row-mt', '1', '-pix_fmt', 'yuv420p', file,
  ], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((resolve, reject) => {
    encoder.on('error', reject);
    encoder.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`The encoder stopped with ${code}`))));
  });
  encoder.stdin.on('error', () => {}); // "close" tells why
  let current = 0;
  for (let i = 0; i < seconds * FPS; i++) {
    while (frames[current + 1]?.at <= i / FPS) current++;
    if (!encoder.stdin.write(frames[current].data)) await Promise.race([new Promise((resolve) => { encoder.stdin.once('drain', resolve); }), done]);
  }
  encoder.stdin.end();
  await done;
}

export async function openPage(browser, baseURL) {
  const context = await browser.newContext({ baseURL, viewport: SIZE, colorScheme: 'light' });
  await context.addInitScript(drawCursor);
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  return page;
}

/** Starts filming. The page must already show what the viewer sees first. */
export async function film(page) {
  const frames = [];
  const steps = [];
  let first = null;
  await page.screencast.start({
    size: SIZE, quality: 92, fps: FPS,
    onFrame({ data }) {
      const now = performance.now();
      first ??= now;
      frames.push({ at: (now - first) / 1000, data });
    },
  });
  while (first === null) await wait(20);
  const seconds = () => (performance.now() - first) / 1000;

  async function moveTo(target) {
    await target.waitFor();
    await target.evaluate((element) => {
      const { top, bottom } = element.getBoundingClientRect();
      if (top < 70 || bottom > window.innerHeight - 20) element.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    await wait(100);
    let box = await target.boundingBox();
    for (let old = null; old?.y !== box.y; ) { // until it has stopped scrolling
      old = box;
      await wait(120);
      box = await target.boundingBox();
    }
    return moveToPoint(box.x + Math.min(box.width / 2, 160), box.y + box.height / 2);
  }
  async function moveToPoint(x, y) {
    await page.evaluate(([left, top, ms]) => window.guideCursor.move(left, top, ms), [x, y, MOVE_MS]);
    await wait(MOVE_MS + 120);
    return [x, y];
  }
  const ring = (point) => page.evaluate(([x, y]) => window.guideCursor.click(x, y), point);

  return {
    /** Starts a step. Its text stays next to the video until the next one. */
    step(title, text) { steps.push({ at: Math.round(seconds() * 10) / 10, title, text }); },
    point: moveTo,
    async click(target) {
      await ring(await moveTo(target));
      await target.click();
      await wait(350);
    },
    async clickAt(x, y) {
      await ring(await moveToPoint(x, y));
      await page.mouse.click(x, y);
      await wait(350);
    },
    async type(target, text) {
      await ring(await moveTo(target));
      await target.click();
      await target.pressSequentially(text, { delay: 55 });
      await wait(250);
    },
    async choose(target, option) {
      await ring(await moveTo(target));
      await target.selectOption(option);
      await wait(500);
    },
    async stop(file) {
      await page.screencast.stop();
      const length = Math.round(seconds() * 10) / 10;
      await encode(frames, length, file);
      return { seconds: length, steps };
    },
  };
}
