// The accounts, for admins. Hospitals manage their own drivers, so an admin
// can only make and change dispatchers here. Admins themselves are never
// changed, so nobody can lock everyone out.

import { Router } from 'express';
import { hashPassword } from '../../auth/passwords.js';
import { createNextUser, newPassword } from '../accounts.js';
import { describe } from '../audit.js';
import { allow } from '../auth.js';
import { HttpError } from '../errors.js';
import { invalidInput, requireObject } from '../validate.js';

const MAX_DISPATCHERS = 50;

export function userRoutes({ users, sessions, runner }) {
  const router = Router();
  router.use(allow('admin'));

  router.get('/', async (req, res) => {
    const list = await users.listAll();
    res.json(list.map(({ id, username, role, disabled, hospitalId }) => ({ id, username, role, disabled: disabled === true, ...(role === 'dispatcher' && hospitalId && { hospitalId }) })));
  });

  router.post('/', async (req, res) => {
    // With a hospital, the login reaches only the calls and ambulances of that hospital, see scope.js.
    const { hospitalId } = requireObject(req.body, ['hospitalId']);
    if (hospitalId !== undefined && !runner.getWorld().hospitals.some(({ id }) => id === hospitalId)) throw new HttpError(404, 'NOT_FOUND', 'No active hospital has that id');
    if ((await users.listAll()).filter(({ role }) => role === 'dispatcher').length >= MAX_DISPATCHERS) {
      throw new HttpError(409, 'TOO_MANY', `There can be ${MAX_DISPATCHERS} dispatcher logins`);
    }
    const password = newPassword();
    const { username } = await createNextUser(users, (n) => `dispatcher-${n}`, { role: 'dispatcher', ...(hospitalId && { hospitalId }), passwordHash: await hashPassword(password) });
    describe(res, username);
    res.status(201).json({ username, password }); // shown once, because only the hash is saved
  });

  async function change(id, changes) {
    const user = await users.updateDispatcher(id, changes);
    if (!user) throw new HttpError(404, 'NOT_FOUND', 'No dispatcher has that id');
    sessions.end(user);
    return user;
  }

  router.patch('/:id', async (req, res) => {
    const { disabled } = requireObject(req.body, ['disabled']);
    if (typeof disabled !== 'boolean') throw invalidInput('disabled must be true or false');
    const { username } = await change(req.params.id, { disabled });
    describe(res, username, { disabled });
    res.status(204).end();
  });

  router.post('/:id/password', async (req, res) => {
    requireObject(req.body, []);
    const password = newPassword();
    const { username } = await change(req.params.id, { passwordHash: await hashPassword(password) });
    describe(res, username);
    res.json({ username, password });
  });

  return router;
}
