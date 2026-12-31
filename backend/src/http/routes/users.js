// The accounts, for admins: one for each person, so that the activity log can
// say who did something. Hospitals manage their own drivers. Admins cannot
// change their own login here, so nobody can lock everyone out.

import { Router } from 'express';
import { hashPassword } from '../../auth/passwords.js';
import { createNextUser, newPassword } from '../accounts.js';
import { describe } from '../audit.js';
import { allow, SECOND_STEP_ROLES } from '../auth.js';
import { HttpError } from '../errors.js';
import { invalidInput, requireObject } from '../validate.js';

const MAX_LOGINS = 50; // of each role
const NAMES = { dispatcher: 'dispatcher', admin: 'admin', hospital: 'staff' };
const PERSON_LENGTH = 60;

export function userRoutes({ users, sessions, runner, realOnly = false }) {
  const router = Router();
  router.use(allow('admin'));

  router.get('/', async (req, res) => {
    const list = await users.listAll();
    res.json(list.map(({ id, username, role, disabled, hospitalId, staff, person, twoFactor }) => ({
      id, username, role, disabled: disabled === true, ...((role === 'dispatcher' || staff) && hospitalId && { hospitalId }),
      ...(staff && { staff: true }), ...(person && { person }), ...(twoFactor && { twoFactor: true }),
    })));
  });

  router.post('/', async (req, res) => {
    // A dispatcher with a hospital reaches only the calls and ambulances of that hospital, see scope.js.
    const { hospitalId, role = 'dispatcher', person } = requireObject(req.body, ['hospitalId', 'role', 'person']);
    if (!Object.hasOwn(NAMES, role)) throw invalidInput(`role must be one of ${Object.keys(NAMES).join(', ')}`);
    if (role === 'hospital' && hospitalId === undefined) throw invalidInput('hospitalId is needed for hospital staff');
    if (role === 'admin' && hospitalId !== undefined) throw invalidInput('An admin belongs to no hospital');
    if (person === undefined ? realOnly : typeof person !== 'string' || !person.trim() || person.length > PERSON_LENGTH) {
      throw invalidInput(`Write whose login this is, with at most ${PERSON_LENGTH} characters. Each person needs an own one.`);
    }
    if (hospitalId !== undefined && !runner.getWorld().hospitals.some(({ id }) => id === hospitalId)) throw new HttpError(404, 'NOT_FOUND', 'No active hospital has that id');
    if ((await users.listAll()).filter((user) => user.role === role && (role !== 'hospital' || user.staff)).length >= MAX_LOGINS) {
      throw new HttpError(409, 'TOO_MANY', `There can be ${MAX_LOGINS} logins of this kind`);
    }
    const password = newPassword();
    const { username } = await createNextUser(users, (n) => `${NAMES[role]}-${n}`, {
      role, ...(hospitalId && { hospitalId }), ...(role === 'hospital' && { staff: true }), ...(person && { person: person.trim() }), passwordHash: await hashPassword(password),
    });
    describe(res, username);
    res.status(201).json({ username, password }); // shown once, because only the hash is saved
  });

  function requireOther(req) {
    if (req.params.id === req.user.id) throw new HttpError(409, 'OWN_LOGIN', 'Another admin has to change your own login');
    return req.params.id;
  }

  async function change(req, changes) {
    const user = await users.updateStaff(requireOther(req), changes);
    if (!user) throw new HttpError(404, 'NOT_FOUND', 'No login that you can change has that id');
    sessions.end(user);
    return user;
  }

  router.patch('/:id', async (req, res) => {
    const { disabled } = requireObject(req.body, ['disabled']);
    if (typeof disabled !== 'boolean') throw invalidInput('disabled must be true or false');
    const { username } = await change(req, { disabled });
    describe(res, username, { disabled });
    res.status(204).end();
  });

  router.post('/:id/password', async (req, res) => {
    requireObject(req.body, []);
    const password = newPassword();
    const { username } = await change(req, { passwordHash: await hashPassword(password) });
    describe(res, username);
    res.json({ username, password });
  });

  // For someone who has lost the phone with the codes. With real ambulances, the next login sets up a new one.
  router.delete('/:id/two-factor', async (req, res) => {
    const id = requireOther(req);
    // Unlike the other changes also for the main login of a hospital: nobody else could help it.
    const user = (await users.listAll()).find((each) => each.id === id && SECOND_STEP_ROLES.includes(each.role));
    if (!user) throw new HttpError(404, 'NOT_FOUND', 'No login with a second step has that id');
    sessions.end(await users.setTwoFactor(id, null));
    describe(res, user.username);
    res.status(204).end();
  });

  return router;
}
