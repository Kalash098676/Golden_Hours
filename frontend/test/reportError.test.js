import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pageName, reportError } from '../src/api/reportError.js';

test('an error report has no secret code of a link, comes once, and stops after five', (t) => {
  const sent = [];
  globalThis.window = { location: { hash: '#/register/SECRET', origin: 'http://x' } };
  t.mock.method(globalThis, 'fetch', async (url, { body }) => { sent.push(JSON.parse(body)); });
  t.after(() => { delete globalThis.window; });
  assert.deepEqual(['#/phone/SECRET', '', '#/live'].map(pageName), ['phone', 'home', 'live']);
  for (const error of ['Script error.', 'ResizeObserver loop limit exceeded', undefined]) reportError(error);
  assert.equal(sent.length, 0);
  for (let i = 0; i < 9; i++) { reportError(new Error(`broken ${i}`)); reportError(new Error(`broken ${i}`)); }
  assert.deepEqual([sent.length, sent[0].page, sent[0].message], [5, 'register', 'broken 0']);
  assert.ok(!JSON.stringify(sent).includes('SECRET'));
});
