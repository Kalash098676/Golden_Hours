import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

const KEY = 'goldenhour.session';
const fakeStorage = () => {
  const items = new Map();
  return { getItem: (key) => items.get(key) ?? null, setItem: (key, value) => items.set(key, value), removeItem: (key) => items.delete(key) };
};
const phone = fakeStorage();
let copies = 0;
/** A new tab: its own sessionStorage, and the localStorage of the phone. */
async function openTab(sessionStorage = fakeStorage()) {
  globalThis.window = { sessionStorage, localStorage: phone };
  const tab = await import(`../src/api/session.js?tab=${copies++}`);
  return { ...tab, sessionStorage };
}
const driver = { token: 't', user: { username: 'driver1', role: 'driver' } };
beforeEach(() => phone.removeItem(KEY));

test('a login normally ends with its tab', async () => {
  const tab = await openTab();
  tab.saveSession({ ...driver, kept: false });
  assert.equal(phone.getItem(KEY), null);
  assert.deepEqual((await openTab(tab.sessionStorage)).getSession(), driver, 'it survives a refresh');
  assert.equal((await openTab()).getSession(), null);
});

test('a kept login works in a new tab until someone logs out', async () => {
  (await openTab()).saveSession({ ...driver, kept: true });
  const [tab, other] = [await openTab(), await openTab()];
  assert.deepEqual(tab.getSession(), driver);

  globalThis.window = { sessionStorage: tab.sessionStorage, localStorage: phone };
  tab.endSession();
  assert.equal(phone.getItem(KEY), null);
  let ended = false;
  other.whenSessionEnds(() => { ended = true; });
  other.onStorageChange({ key: 'goldenhour.language', newValue: null });
  assert.equal(ended, false);
  other.onStorageChange({ key: KEY, newValue: null });
  assert.deepEqual([ended, other.getSession()], [true, null]);
});

test('logging out in the tab of an admin leaves the kept login of the driver alone', async () => {
  (await openTab()).saveSession({ ...driver, kept: true });
  const admin = await openTab();
  admin.saveSession({ token: 'a', user: { username: 'admin', role: 'admin' }, kept: false });
  admin.endSession();
  assert.notEqual(phone.getItem(KEY), null);
});

test('the page works when the browser blocks storage', async () => {
  globalThis.window = { get sessionStorage() { throw new Error('blocked'); }, get localStorage() { throw new Error('blocked'); } };
  const tab = await import(`../src/api/session.js?tab=${copies++}`);
  tab.saveSession({ ...driver, kept: true });
  assert.deepEqual(tab.getSession(), driver);
  tab.endSession();
  assert.equal(tab.getSession(), null);
});
