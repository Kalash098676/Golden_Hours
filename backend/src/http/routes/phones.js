// Phones on the live map. Staff create a link. Whoever opens it on a phone
// needs no account: the secret code in the link is the permission.

import { Router } from 'express';
import { allow } from '../auth.js';
import { HttpError } from '../errors.js';
import { invalidInput, requireNodeNear, requireObject } from '../validate.js';

function requireCode({ code }) {
  if (typeof code !== 'string' || code.length > 50) throw invalidInput('code must be the text from the link');
  return code;
}

/** For the phone itself. The code comes in the body, because addresses end up in logs. */
export function phoneRoutes({ graph, phones, area = null }) {
  const router = Router();
  // So that the phone can move its place to the right map before it sends anything.
  router.post('/area', (req, res) => {
    const code = requireCode(requireObject(req.body, ['code']));
    if (area && !phones.has(code)) throw new HttpError(410, 'LINK_ENDED', 'This link has ended. Ask for a new one.');
    res.json({ name: area?.name ?? null, centre: area?.centre ?? null, bbox: area?.bbox ?? null });
  });
  router.post('/position', (req, res) => {
    const body = requireObject(req.body, ['code', 'position']);
    const code = requireCode(body);
    requireNodeNear(graph, body.position, 'position');
    if (!phones.move(code, body.position)) throw new HttpError(410, 'LINK_ENDED', 'This link has ended. Ask for a new one.');
    res.status(204).end();
  });
  router.post('/pause', (req, res) => {
    phones.pause(requireCode(requireObject(req.body, ['code'])));
    res.status(204).end();
  });
  return router;
}

/** For staff. */
export function phoneAdminRoutes({ phones }) {
  const router = Router();
  const staff = allow('admin', 'dispatcher');
  router.get('/', staff, (req, res) => res.json(phones.list()));
  router.post('/', staff, (req, res) => {
    const invite = phones.invite();
    if (!invite) throw new HttpError(409, 'TOO_MANY', 'Too many phone links are open. Stop all phones first.');
    res.status(201).json(invite);
  });
  router.delete('/', staff, (req, res) => {
    phones.removeAll();
    res.status(204).end();
  });
  return router;
}
