// JSON Web Tokens: a signed note saying who the user is and what their role is.
// Anyone can read a token, but only the server can create a valid one.

import jwt from 'jsonwebtoken';

const LIFETIME = '8h';
// For drivers who stay logged in on their phone. The WebSocket hub ends a login with a timer,
// and timers cannot be longer than 24 days.
const KEPT_LIFETIME = '7d';
const ALGORITHM = 'HS256';

export function createTokens(secret) {
  return {
    sign({ id, username, role, ambulanceId = null, hospitalId, version }, { keep = false } = {}) {
      // hospitalId and version are left out of the token when a user has none.
      return jwt.sign({ username, role, ambulanceId, hospitalId, version }, secret, { subject: id, expiresIn: keep ? KEPT_LIFETIME : LIFETIME, algorithm: ALGORITHM });
    },
    /** Returns the user, or null if the token is missing, changed or expired. */
    verify(token) {
      try {
        // Naming the algorithm stops a token from choosing a weaker one itself.
        const { sub, username, role, ambulanceId, hospitalId, version, exp } = jwt.verify(token, secret, { algorithms: [ALGORITHM] });
        return {
          id: sub, username, role, ambulanceId, ...(hospitalId && { hospitalId }), ...(version && { version }), expiresAt: exp * 1000,
        };
      } catch {
        return null;
      }
    },
  };
}
