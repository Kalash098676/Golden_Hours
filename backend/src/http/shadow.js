// In shadow mode the server refuses everything that would tell a crew or a hospital what to do.

import { HttpError } from './errors.js';

const CLOSED = [/^POST \/ambulances\/[^/]+\/reposition$/, /^POST \/emergencies\/[^/]+\/route$/, /^POST \/hospital\/patients\//];

export const watchesOnly = (status = 409) => new HttpError(status, 'SHADOW_MODE', 'GoldenHour only watches here. Work as usual, without it.');

export function refuseInstructions(req, res, next) {
  if (req.user.role === 'driver') return next(watchesOnly(403));
  const isClosed = CLOSED.some((route) => route.test(`${req.method} ${req.path.replace(/\/+$/, '')}`)) || (req.method === 'PATCH' && req.body?.autoMove);
  return next(isClosed ? watchesOnly() : undefined);
}
