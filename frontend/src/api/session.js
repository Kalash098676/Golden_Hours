// Keeps the login for this browser tab. sessionStorage survives a page refresh
// but is cleared when the tab closes.

const KEY = 'goldenhour.session';
let session = read();
let onEnd = () => {};

function read() {
  try {
    return JSON.parse(sessionStorage.getItem(KEY));
  } catch {
    return null;
  }
}

export const getSession = () => session;

export function saveSession(next) {
  session = next;
  sessionStorage.setItem(KEY, JSON.stringify(next));
}

/** Logs out and tells the app, for example after the token has expired. */
export function endSession(message = '') {
  session = null;
  sessionStorage.removeItem(KEY);
  onEnd(message);
}

export function whenSessionEnds(callback) {
  onEnd = callback;
}
