// Limits how often something may happen. The counts are in memory, so they
// reset with the server. Several servers would need to share them.

import { clientAddress } from './clientAddress.js';
import { HttpError } from './errors.js';

/** Counts per key and blocks a key after too many within the time window. */
export function createLimiter({ max, windowMs, now = Date.now }) {
  const counts = new Map(); // key -> { count, until }
  let nextCleanup = 0;

  function current(key) {
    const entry = counts.get(key);
    return entry && entry.until > now() ? entry : null;
  }
  /** Once per window is enough, so that a flood of requests does not make this slow. */
  function cleanUp() {
    if (now() < nextCleanup) return;
    nextCleanup = now() + windowMs;
    for (const [key, { until }] of counts) if (until <= now()) counts.delete(key);
  }

  return {
    isBlocked: (key) => (current(key)?.count ?? 0) >= max,
    add(key) {
      cleanUp();
      const entry = current(key) ?? { count: 0, until: now() + windowMs };
      counts.set(key, { ...entry, count: entry.count + 1 });
    },
    /** Takes one back, for example because the login turned out to be right. */
    undo(key) {
      const entry = current(key);
      if (entry?.count > 0) counts.set(key, { ...entry, count: entry.count - 1 });
    },
    reset: (key) => counts.delete(key),
    /** Seconds until a key is free again, at least 1. */
    retryAfter: (key) => Math.max(1, Math.ceil(((current(key)?.until ?? 0) - now()) / 1000)),
  };
}

/**
 * Middleware: a limit for all requests of one visitor. It is far above what the
 * pages need, because everyone in one building can share an address.
 */
export function limitRequests({ max = 600, windowMs = 60_000, behindProxy = false } = {}) {
  const limiter = createLimiter({ max, windowMs });
  return (req, res, next) => {
    const address = clientAddress(req, behindProxy);
    if (limiter.isBlocked(address)) {
      res.set('Retry-After', String(limiter.retryAfter(address)));
      return next(new HttpError(429, 'TOO_MANY_REQUESTS', 'Too many requests. Please wait a minute.'));
    }
    limiter.add(address);
    return next();
  };
}
