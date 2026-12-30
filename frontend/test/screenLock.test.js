import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keepScreenOn } from '../src/screenLock.js';

const settle = () => new Promise((resolve) => setImmediate(resolve));

function fakeBrowser({ refuse = false } = {}) {
  const page = new EventTarget();
  page.visibilityState = 'visible';
  const browser = { page, locks: [], log: [] };
  browser.show = async (state) => {
    page.visibilityState = state;
    if (state === 'hidden') browser.locks.at(-1)?.release();
    page.dispatchEvent(new Event('visibilitychange'));
    await settle();
  };
  browser.wakeLock = {
    async request() {
      if (refuse) throw new Error('battery is low');
      const lock = new EventTarget();
      lock.release = async () => {
        if (lock.released) return;
        lock.released = true;
        lock.dispatchEvent(new Event('release'));
      };
      browser.locks.push(lock);
      return lock;
    },
  };
  browser.onChange = (on) => browser.log.push(on);
  return browser;
}

test('the screen stays on, also after the page was hidden for a while', async () => {
  const browser = fakeBrowser();
  const end = keepScreenOn(browser);
  await settle();
  assert.deepEqual(browser.log, [true]);
  await browser.show('hidden');
  await browser.show('visible');
  assert.equal(browser.locks.length, 2);
  end();
  assert.ok(browser.locks.every(({ released }) => released));
  await browser.show('visible');
  assert.equal(browser.locks.length, 2, 'nothing is asked after the end');
  assert.deepEqual(browser.log, [true, true]);
});

test('the driver is told when the browser cannot keep the screen on', async () => {
  const old = fakeBrowser();
  keepScreenOn({ ...old, wakeLock: null })();
  assert.deepEqual(old.log, [false]);

  const refused = fakeBrowser({ refuse: true });
  keepScreenOn(refused);
  await settle();
  assert.deepEqual(refused.log, [false]);

  const taken = fakeBrowser();
  keepScreenOn(taken);
  await settle();
  await taken.locks[0].release();
  assert.deepEqual(taken.log, [true, false]);
});

test('a lock that arrives after sharing ended is given back', async () => {
  const browser = fakeBrowser();
  keepScreenOn(browser)();
  await settle();
  assert.ok(browser.locks[0].released);
});
