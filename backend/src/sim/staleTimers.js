// Notices when a phone goes silent. Used for the phones of drivers and for
// phones that joined with a link.

export const STALE_MS = 30_000;

/** @param {(id: string) => void} options.onStale  called once when `id` was silent for too long */
export function createStaleTimers({ staleMs = STALE_MS, onStale }) {
  const timers = new Map();
  const clear = (id) => {
    clearTimeout(timers.get(id));
    timers.delete(id);
  };
  return {
    clear,
    /** An update arrived: the time starts again. */
    touch(id) {
      clear(id);
      const timer = setTimeout(() => { timers.delete(id); onStale(id); }, staleMs);
      timer.unref();
      timers.set(id, timer);
    },
  };
}
