// The audit log: who changed what, and when. It covers admins, dispatchers and
// hospitals. What drivers decide about a patient is in the severity log.

import { Router } from 'express';
import { actionOf } from './auditActions.js';
import { allow } from './auth.js';
import { invalidInput, requireWholeNumber } from './validate.js';

/**
 * Adds to the entry of this request what was changed. The request itself is
 * never copied into the log, because it can contain a password.
 */
export function describe(res, target, details = null) {
  res.locals.audit = { target, details };
}

/** Middleware, after the login check: writes an entry once a change has worked. */
export function recordChanges(audit) {
  return (req, res, next) => {
    if (req.method === 'GET' || req.user.role === 'driver') return next();
    const path = req.originalUrl.split('?')[0].replace(/^\/api/, '').replace(/\/$/, '');
    res.on('finish', () => {
      if (res.statusCode >= 400) return;
      const action = actionOf(req.method, path);
      if (action === null) return;
      const { target = null, details = null } = res.locals.audit ?? {};
      audit.record({ by: req.user.username, role: req.user.role, action: action ?? `${req.method} ${path}`, target, details });
    });
    return next();
  };
}

export function auditRoutes({ audit }) {
  const router = Router();
  router.get('/', allow('admin'), async (req, res) => {
    const limit = requireWholeNumber(Number(req.query.limit ?? 50), 'limit', { min: 1, max: 100 });
    const { before } = req.query;
    if (before !== undefined && !/^[0-9a-f]{24}$/.test(before)) throw invalidInput('before must be the id of an entry');
    res.json(await audit.list({ limit, before }));
  });
  return router;
}
