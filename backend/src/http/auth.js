import { Router } from 'express';
import { hashPassword, verifyPassword } from '../auth/passwords.js';
import { createSessions } from '../auth/sessions.js';
import { clientAddress } from './clientAddress.js';
import { HttpError } from './errors.js';
import { createLimiter } from './rateLimit.js';
import { invalidInput, requireObject } from './validate.js';

/** Middleware: only continue with a valid token. Adds req.user. */
export function authenticate(sessions) {
  return (req, res, next) => {
    const [scheme, token] = (req.get('authorization') ?? '').split(' ');
    req.user = scheme === 'Bearer' ? sessions.verify(token) : null;
    next(req.user ? undefined : new HttpError(401, 'NOT_LOGGED_IN', 'Please log in'));
  };
}

/** Middleware: only continue if the user has one of these roles. */
export function allow(...roles) {
  return (req, res, next) => {
    next(roles.includes(req.user.role) ? undefined : new HttpError(403, 'FORBIDDEN', 'Your role cannot do this'));
  };
}

const publicUser = ({ username, role, ambulanceId = null }) => ({ username, role, ambulanceId });

/** @param {boolean} deps.behindProxy  true when visitors arrive through the host's proxy */
export function authRoutes({ users, tokens, sessions = createSessions({ tokens }), behindProxy = false }) {
  const router = Router();
  const limiter = createLimiter({ max: 10, windowMs: 15 * 60 * 1000 });
  // Checked when the username does not exist, so both failures take equally long.
  const dummyHash = hashPassword('no such user');

  router.post('/login', async (req, res) => {
    const { username, password, keep = false } = requireObject(req.body, ['username', 'password', 'keep']);
    if (typeof username !== 'string' || typeof password !== 'string' || !username || password.length > 200) {
      throw invalidInput('Send a username and a password');
    }
    if (typeof keep !== 'boolean') throw invalidInput('keep must be true or false');
    const name = username.trim().toLowerCase();
    // The address is part of the key, so a stranger's failures never lock out the real user.
    const key = `${clientAddress(req, behindProxy)} ${name}`;
    if (limiter.isBlocked(key)) {
      throw new HttpError(429, 'TOO_MANY_ATTEMPTS', 'Too many failed logins. Try again in 15 minutes.');
    }
    const user = await users.findByUsername(name);
    const correct = await verifyPassword(password, user?.passwordHash ?? (await dummyHash));
    if (!user || !correct || user.disabled) {
      limiter.fail(key);
      throw new HttpError(401, 'WRONG_LOGIN', 'Wrong username or password'); // does not say which
    }
    limiter.reset(key);
    const kept = keep && user.role === 'driver'; // other accounts can do more harm on a lost phone
    res.json({ token: sessions.sign(user, { keep: kept }), user: publicUser(user), kept });
  });

  router.get('/me', authenticate(sessions), (req, res) => res.json(publicUser(req.user)));
  return router;
}
