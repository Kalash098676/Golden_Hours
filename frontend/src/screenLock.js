// Keeps the screen on while a phone shares its location, because a locked
// phone stops sending. Some browsers cannot do this, and any browser may refuse.

/**
 * @param {(on: boolean) => void} options.onChange  false: the driver has to keep the screen on
 * @returns {() => void}  lets the screen turn off again
 */
export function keepScreenOn({ onChange, wakeLock = navigator.wakeLock, page = document }) {
  let active = true;
  let lock = null;
  let asking = false;

  async function ask() {
    // The browser takes the lock away while the page is hidden, so ask again afterwards.
    if (!active || lock || asking || page.visibilityState !== 'visible') return;
    asking = true;
    try {
      const next = await wakeLock.request('screen');
      if (!active) {
        next.release().catch(() => {});
        return;
      }
      lock = next;
      lock.addEventListener('release', () => {
        lock = null;
        if (active && page.visibilityState === 'visible') onChange(false); // for example when the battery is low
      });
      onChange(true);
    } catch {
      if (active) onChange(false);
    } finally {
      asking = false;
    }
  }

  if (!wakeLock) {
    onChange(false);
    return () => {};
  }
  page.addEventListener('visibilitychange', ask);
  ask();
  return () => {
    active = false;
    page.removeEventListener('visibilitychange', ask);
    lock?.release().catch(() => {});
  };
}
