// Phones that share their location and appear on the live map. Everything stays
// in memory: positions are real personal data, so they are never saved or logged,
// and only the newest one is kept.

import { randomBytes } from 'node:crypto';
import { createStaleTimers } from './staleTimers.js';

export const INVITE_MS = 2 * 3600 * 1000; // a link works for two hours
export const MAX_INVITES = 5;

/** @param {(phones: object[]) => void} options.onChange  called with every phone that is visible now */
export function createPhones({ onChange, now = Date.now, staleMs }) {
  const invites = new Map(); // secret code -> { id, name, expiresAt, position }
  const timers = createStaleTimers({ staleMs, onStale: hide });
  let lastId = 0;

  const list = () => [...invites.values()].filter(({ position }) => position).map(({ id, name, position }) => ({ id, name, position }));

  function find(code) {
    for (const [old, { expiresAt }] of invites) if (expiresAt <= now()) remove(old);
    return invites.get(code) ?? null;
  }

  /** A phone that is silent disappears, but its link still works. */
  function hide(code) {
    timers.clear(code);
    const phone = invites.get(code);
    if (!phone?.position) return;
    phone.position = null;
    onChange(list());
  }

  function remove(code) {
    hide(code);
    invites.delete(code);
  }

  return {
    list,
    /** If this link belongs to this area. */
    has: (code) => find(code) !== null,
    /** Whether any link still works. */
    isOpen: () => { find(null); return invites.size > 0; },
    /** The code is the only key, so it must be impossible to guess. Null when there are too many. */
    invite() {
      find(null); // drops expired ones
      if (invites.size >= MAX_INVITES) return null;
      const code = randomBytes(16).toString('base64url');
      const id = `phone-${++lastId}`;
      const expiresAt = now() + INVITE_MS;
      invites.set(code, { id, name: `Phone ${lastId}`, expiresAt, position: null });
      return { code, expiresAt };
    },
    /** Returns false when the link has ended. */
    move(code, position) {
      const phone = find(code);
      if (!phone) return false;
      phone.position = position;
      timers.touch(code);
      onChange(list());
      return true;
    },
    /** The phone leaves the map. Its link still works, so its owner can start again. */
    pause(code) {
      hide(code);
    },
    /** Ends every link at once. */
    removeAll() {
      for (const code of [...invites.keys()]) remove(code);
    },
  };
}
