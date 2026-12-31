import { Router } from 'express';
import { clientAddress } from '../clientAddress.js';
import { createLimiter } from '../rateLimit.js';
import { logLine } from '../requestLog.js';
import { requireObject } from '../validate.js';

const HOUR_MS = 3600 * 1000;
const short = (value, length) => (typeof value === 'string' ? value.slice(0, length) : '');

/** Errors on the pages of users. Anyone can send them, so they are only written to the log and never cause an alert. */
export function clientErrorRoutes({ behindProxy, logClientError = (entry) => logLine('warn', 'PAGE ERROR', entry) }) {
  const router = Router();
  const perVisitor = createLimiter({ max: 20, windowMs: HOUR_MS });
  const together = createLimiter({ max: 200, windowMs: HOUR_MS });

  router.post('/', (req, res) => {
    const { message, page, source } = requireObject(req.body, ['message', 'page', 'source']);
    const visitor = clientAddress(req, behindProxy);
    if (!perVisitor.isBlocked(visitor) && !together.isBlocked('all')) {
      perVisitor.add(visitor);
      together.add('all');
      logClientError({ message: short(message, 300), page: short(page, 30), source: short(source, 200) });
    }
    res.status(204).end();
  });
  return router;
}
