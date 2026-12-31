// The door for GPS trackers in vehicles. A tracker server (such as Traccar) sends each place here with a secret of
// its own. It is no login: whoever has the secret can only send places.

import { createHash, timingSafeEqual } from 'node:crypto';
import express, { Router } from 'express';
import { readTrackerMessage } from '../../core/trackerReading.js';
import { clientAddress } from '../clientAddress.js';
import { HttpError } from '../errors.js';
import { createLimiter } from '../rateLimit.js';
import { invalidInput } from '../validate.js';

const digest = (text) => createHash('sha256').update(text).digest();

export function trackerRoutes({ trackers, trackerSecret = null, behindProxy = false }) {
  const router = Router();
  const windowMs = 60_000;
  const wrong = createLimiter({ max: 30, windowMs });
  const right = createLimiter({ max: 6000, windowMs }); // one server sends the places of all vehicles
  const wanted = trackerSecret && digest(`Bearer ${trackerSecret}`);

  // Checked before the message is read.
  router.use((req, res, next) => {
    if (!wanted) return next(new HttpError(404, 'NOT_FOUND', 'This server takes no trackers'));
    const address = clientAddress(req, behindProxy);
    const isRight = timingSafeEqual(digest(req.get('authorization') ?? ''), wanted);
    if ((!isRight && wrong.isBlocked(address)) || (isRight && right.isBlocked('all'))) return next(new HttpError(429, 'TOO_MANY_REQUESTS', 'Too many requests. Please wait a minute.'));
    if (isRight) right.add('all');
    else wrong.add(address);
    return next(isRight ? undefined : new HttpError(401, 'WRONG_SECRET', 'The secret is wrong'));
  });
  router.use(express.json({ limit: '20kb' }));

  // A place that is not used still gets 200, or the sender would repeat it for nothing.
  router.post('/positions', async (req, res) => {
    const message = readTrackerMessage(req.body, Date.now());
    if (!message) throw invalidInput('Send { position, device } as Traccar forwards them in JSON');
    res.json({ ignored: await trackers.receive(message) });
  });
  return router;
}
