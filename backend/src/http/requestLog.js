// One line of JSON for each change, failure and slow answer, so that a complaint can be followed through the log.
// Never the address itself: it can hold the secret code of a link. Only the pattern of the route is kept.

import { randomUUID } from 'node:crypto';

const SLOW_MS = 1000;
/** Phones send their place every few seconds. Those lines would hide all others. */
const TOO_MANY = ['/api/driver/location', '/api/phone', '/api/tracker', '/api/client-errors'];

/** A line that a program can read. The word in `event` is what people search for. */
export const logLine = (level, event, fields, write = console[level]) => write(JSON.stringify({ at: new Date().toISOString(), level, event, ...fields }));

/** The text of an error with its lines of code, for the log only. */
export const describeError = (error) => (error instanceof Error ? error.stack ?? error.message : String(error));

/** Such as /api/ambulances/:id, or null if no route was reached. Express forgets the first part after an error. */
export function routeOf({ route, originalUrl }) {
  if (!route) return null;
  const parts = (path) => path.split('?')[0].split('/').filter(Boolean);
  const [address, pattern] = [parts(originalUrl), parts(route.path)];
  return `/${[...address.slice(0, address.length - pattern.length), ...pattern].join('/')}`;
}

/** Middleware, before all others: gives each request a number. Visitors cannot choose it, or they could fake lines. */
export function followRequests({ write = console.log, slowMs = SLOW_MS } = {}) {
  return (req, res, next) => {
    const start = performance.now();
    req.id = randomUUID().slice(0, 8);
    res.set('X-Request-Id', req.id);
    const path = req.originalUrl.split('?')[0];
    const isFrequent = TOO_MANY.some((each) => path.startsWith(each));
    res.on('finish', () => {
      const ms = Math.round(performance.now() - start);
      const isChange = !['GET', 'OPTIONS', 'HEAD'].includes(req.method) && !isFrequent;
      if (!isChange && ms < slowMs && res.statusCode < 500) return;
      logLine(res.statusCode >= 500 ? 'error' : 'info', 'REQUEST', { id: req.id, method: req.method, route: routeOf(req), status: res.statusCode, ms, ...(req.user && { role: req.user.role }) }, write);
    });
    next();
  };
}
