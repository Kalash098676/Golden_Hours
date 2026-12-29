import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPhones, INVITE_MS, MAX_INVITES } from '../src/sim/phones.js';

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('a phone is visible from its first position until it pauses', () => {
  const seen = [];
  const phones = createPhones({ onChange: (list) => seen.push(list) });
  const { code } = phones.invite();
  assert.ok(code.length >= 22);
  assert.deepEqual(phones.list(), []);
  assert.ok(phones.move(code, [1, 2]) && phones.move(code, [1, 3]));
  assert.deepEqual(phones.list(), [{ id: 'phone-1', name: 'Phone 1', position: [1, 3] }]);
  phones.pause(code);
  assert.deepEqual(seen.at(-1), []);
  assert.ok(phones.move(code, [1, 4]), 'the link still works after a pause');
  phones.removeAll();
  assert.equal(phones.move(code, [1, 5]), false);
  assert.deepEqual(phones.list(), []);
});

test('a silent phone disappears by itself', async () => {
  const phones = createPhones({ onChange: () => {}, staleMs: 20 });
  phones.move(phones.invite().code, [1, 2]);
  const keepAlive = setTimeout(() => {}, 200); // the phone's own timer does not keep Node running
  await pause(80);
  clearTimeout(keepAlive);
  assert.deepEqual(phones.list(), []);
});

test('links expire, and there is a limit', () => {
  let time = 0;
  const phones = createPhones({ onChange: () => {}, now: () => time });
  const links = Array.from({ length: MAX_INVITES }, () => phones.invite());
  assert.equal(new Set(links.map(({ code }) => code)).size, MAX_INVITES);
  assert.equal(phones.invite(), null);
  phones.move(links[0].code, [1, 2]);
  time = INVITE_MS;
  assert.equal(phones.move(links[0].code, [1, 2]), false);
  assert.deepEqual(phones.list(), []);
  assert.ok(phones.invite());
});
