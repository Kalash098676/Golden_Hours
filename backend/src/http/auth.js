import { Router } from 'express';
import { hashPassword, verifyPassword } from '../auth/passwords.js';
import { createSessions } from '../auth/sessions.js';
import { findStep, newSecret, setupLink } from '../auth/twoFactor.js';
import { isDemoLogin } from '../core/seedData.js';
import { clientAddress } from './clientAddress.js';
import { HttpError } from './errors.js';
import { scopeOf } from './scope.js';
import { watchesOnly } from './shadow.js';
import { createLimiter } from './rateLimit.js';
import { invalidInput, requireObject } from './validate.js';

/** Middleware: only continue with a valid token. Adds req.user. @param verify  which tokens count */
export function authenticate(sessions, verify = sessions.verify) {
  return (req, res, next) => {
    const [scheme, token] = (req.get('authorization') ?? '').split(' ');
    req.user = scheme === 'Bearer' ? verify(token) : null;
    next(req.user ? undefined : new HttpError(401, 'NOT_LOGGED_IN', 'Please log in'));
  };
}

/** Middleware: only continue if the user has one of these roles. */
export function allow(...roles) {
  return (req, res, next) => {
    next(roles.includes(req.user.role) ? undefined : new HttpError(403, 'FORBIDDEN', 'Your role cannot do this'));
  };
}

const publicUser = (user) => ({ username: user.username, role: user.role, ambulanceId: user.ambulanceId ?? null, ...(scopeOf(user) && { hospitalId: user.hospitalId }) });

/** These can see patients. With real ambulances they need the second step. A driver sees only the own job. */
export const SECOND_STEP_ROLES = ['admin', 'dispatcher', 'hospital'];
const SETUP_MS = 10 * 60 * 1000;

/**
 * @param {boolean} deps.behindProxy  true when visitors arrive through the host's proxy
 * @param {object} deps.vault  encrypts the secrets of the second step, see auth/twoFactor.js
 * @param {() => void} deps.onFailedLogin  for the alert when somebody guesses passwords
 * @param {boolean} deps.realOnly  real ambulances: staff and hospitals must use the second step
 */
export function authRoutes({ users, tokens, sessions = createSessions({ tokens }), vault, realOnly = false, shadow = false, behindProxy = false, audit = { record() {} }, crewContact = {}, onFailedLogin = () => {} }) {
  const router = Router();
  const perUser = createLimiter({ max: 10, windowMs: 15 * 60 * 1000 });
  // Stops someone who tries one password with many usernames. Higher, because a hospital can share one address.
  const perVisitor = createLimiter({ max: 50, windowMs: 15 * 60 * 1000 });
  // For each user, whatever the address: only someone who knows the password gets this far.
  const perCode = createLimiter({ max: 10, windowMs: 15 * 60 * 1000 });
  const setups = new Map(); // user id -> the secret that a person is just typing into the app
  const note = (user, action) => {
    if (user && user.role !== 'driver') audit.record({ by: user.username, role: user.role, action, target: null, details: null });
  };
  // Checked when the username does not exist, so both failures take equally long.
  const dummyHash = hashPassword('no such user');

  router.post('/login', async (req, res) => {
    const { username, password, keep = false, code } = requireObject(req.body, ['username', 'password', 'keep', 'code']);
    if (typeof username !== 'string' || typeof password !== 'string' || !username || password.length > 200) {
      throw invalidInput('Send a username and a password');
    }
    if (typeof keep !== 'boolean') throw invalidInput('keep must be true or false');
    const name = username.trim().toLowerCase();
    // The address is part of the key, so a stranger's failures never lock out the real user.
    const visitor = clientAddress(req, behindProxy);
    const key = `${visitor} ${name}`;
    if (perUser.isBlocked(key) || perVisitor.isBlocked(visitor)) {
      onFailedLogin();
      throw new HttpError(429, 'TOO_MANY_ATTEMPTS', 'Too many failed logins. Try again in 15 minutes.');
    }
    // Counted before the slow check, so that many guesses at the same moment cannot get past the limit.
    perUser.add(key);
    perVisitor.add(visitor);
    const user = await users.findByUsername(name);
    const correct = await verifyPassword(password, user?.passwordHash ?? (await dummyHash));
    if (!user || !correct || user.disabled || (realOnly && isDemoLogin(user.username))) {
      onFailedLogin();
      note(user, 'login.failed');
      throw new HttpError(401, 'WRONG_LOGIN', 'Wrong username or password'); // does not say which
    }
    if (shadow && user.role === 'driver') {
      perUser.reset(key);
      perVisitor.undo(visitor);
      throw watchesOnly(403);
    }
    if (user.twoFactor) {
      perVisitor.undo(visitor);
      await checkCode(user, code);
      perVisitor.add(visitor);
    }
    perUser.reset(key);
    perVisitor.undo(visitor);
    if (realOnly && SECOND_STEP_ROLES.includes(user.role) && !user.twoFactor) {
      res.json({ token: sessions.sign(user, { mustSetUp: true }), user: { ...publicUser(user), mustSetUp: true }, kept: false });
      return;
    }
    note(user, 'login');
    const kept = keep && user.role === 'driver'; // other accounts can do more harm on a lost phone
    res.json({ token: sessions.sign(user, { keep: kept }), user: publicUser(user), kept });
  });

  async function checkCode(user, code) {
    if (code === undefined) throw new HttpError(401, 'CODE_NEEDED', 'Type the code from your app');
    if (perCode.isBlocked(user.id)) throw new HttpError(429, 'TOO_MANY_ATTEMPTS', 'Too many wrong codes. Try again in 15 minutes.');
    perCode.add(user.id);
    const step = findStep(vault.open(user.twoFactor.secret), code);
    // A code that somebody has read over the shoulder is worth nothing once it was used.
    if (step === null || !(await users.useStep(user.id, step))) {
      onFailedLogin();
      note(user, 'login.wrongCode');
      throw new HttpError(401, 'WRONG_CODE', 'This code is wrong or was already used. Wait for the next one.');
    }
    perCode.reset(user.id);
  }

  router.post('/logout', authenticate(sessions, sessions.verifyAny), (req, res) => {
    sessions.endOne(req.user);
    note(req.user, 'logout');
    // This phone must not ring any more for the calls of somebody else.
    if (req.user.role === 'driver') crewContact.subscriptions?.removeUsers([req.user.id]).catch((error) => console.error(`Could not forget the phone of a driver: ${error.message}`));
    res.status(204).end();
  });

  // Turning the second step on. Someone who is logged in types the password again, so that an open page is not enough.
  router.post('/two-factor/start', authenticate(sessions, sessions.verifyAny), async (req, res) => {
    const { password } = requireObject(req.body, ['password']);
    const { id, username, role, mustSetUp } = req.user;
    // The demo's other logins are shared, so there only an admin has a second step.
    if (!(realOnly ? SECOND_STEP_ROLES : ['admin']).includes(role)) throw new HttpError(403, 'FORBIDDEN', 'This login has no second step');
    const user = await users.findByUsername(username);
    if (user.twoFactor) throw new HttpError(409, 'ALREADY_ON', 'The second step is already on. An admin can reset it.');
    if (!mustSetUp) {
      if (perCode.isBlocked(id)) throw new HttpError(429, 'TOO_MANY_ATTEMPTS', 'Too many attempts. Try again in 15 minutes.');
      perCode.add(id);
      if (typeof password !== 'string' || password.length > 200 || !(await verifyPassword(password, user.passwordHash))) throw new HttpError(400, 'WRONG_PASSWORD', 'The password is wrong');
      perCode.reset(id);
    }
    const secret = newSecret();
    setups.set(id, { secret, until: Date.now() + SETUP_MS });
    res.json({ secret, link: setupLink(username, secret) });
  });

  router.post('/two-factor/confirm', authenticate(sessions, sessions.verifyAny), async (req, res) => {
    const { code } = requireObject(req.body, ['code']);
    const { id } = req.user;
    const setup = setups.get(id);
    if (!setup || setup.until < Date.now()) throw new HttpError(409, 'NOT_STARTED', 'Start the setup again');
    const lastStep = findStep(setup.secret, code);
    if (lastStep === null) throw new HttpError(400, 'WRONG_CODE', 'This code is wrong. Check the time of your phone, and type the newest code.');
    setups.delete(id);
    const user = await users.setTwoFactor(id, { secret: vault.seal(setup.secret), lastStep });
    sessions.end(user);
    note(user, 'twoFactor.on');
    res.json({ token: sessions.sign(user), user: publicUser(user), kept: false });
  });

  router.get('/me', authenticate(sessions), (req, res) => res.json(publicUser(req.user)));
  return router;
}
