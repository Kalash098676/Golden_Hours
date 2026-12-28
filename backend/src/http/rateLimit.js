/**
 * Counts failures per key and blocks a key after too many. The counts are in
 * memory, so they reset with the server. Several servers would need to share them.
 */
export function createLimiter({ max, windowMs, now = Date.now }) {
  const failures = new Map(); // key -> { count, until }
  return {
    isBlocked(key) {
      const entry = failures.get(key);
      return Boolean(entry && entry.until > now() && entry.count >= max);
    },
    fail(key) {
      for (const [old, { until }] of failures) if (until <= now()) failures.delete(old);
      const entry = failures.get(key) ?? { count: 0, until: now() + windowMs };
      failures.set(key, { ...entry, count: entry.count + 1 });
    },
    reset: (key) => failures.delete(key),
  };
}
