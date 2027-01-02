// Keeps the login. Normally that is for this browser tab: sessionStorage
// survives a page refresh but is cleared when the tab closes. A driver can
// choose to stay logged in on the phone, and only then localStorage is used.

import { chooseArea } from './area.js';

const KEY = 'goldenhour.session';
let onEnd = () => {};
let kept = false; // this tab uses the login that stays on the phone
let session = read();

function parse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// Storage can be blocked by the browser. The login then lasts until the page closes.
function use(storage, action) {
  try {
    return action(window[storage]);
  } catch {
    return null;
  }
}

function read() {
  const ofTab = parse(use('sessionStorage', (storage) => storage.getItem(KEY)));
  if (ofTab) return ofTab; // for example an admin in a second tab
  const ofPhone = parse(use('localStorage', (storage) => storage.getItem(KEY)));
  kept = ofPhone !== null;
  return ofPhone;
}

export const getSession = () => session;

/** `kept` comes from the server, which allows it only for drivers. */
export function saveSession({ kept: keep = false, ...next }) {
  session = next;
  kept = keep;
  use(keep ? 'localStorage' : 'sessionStorage', (storage) => storage.setItem(KEY, JSON.stringify(next)));
}

/** Logs out and tells the app, for example after the token has expired. */
export function endSession(message = '') {
  use(kept ? 'localStorage' : 'sessionStorage', (storage) => storage.removeItem(KEY));
  chooseArea(null);
  session = null;
  kept = false;
  onEnd(message);
}

export function whenSessionEnds(callback) {
  onEnd = callback;
}

/** Logging out in one tab also logs out the other tabs that use the same kept login. */
export function onStorageChange({ key, newValue }) {
  if (kept && (key === KEY || key === null) && !newValue) endSession();
}
