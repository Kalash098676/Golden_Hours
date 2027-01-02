// A dispatcher can belong to one hospital. Then this login reaches only the
// calls and ambulances of that hospital. Routes are closed unless they are
// listed here, so a new route shows nothing by accident.

import { isCallOf } from '../core/ownership.js';
import { HttpError } from './errors.js';

const OPEN = [/^GET \/(network|ambulances|hospitals|area)$/, /^(GET|POST) \/emergencies(\/|$)/, /^POST \/ambulances\/[^/]+\/duty$/, /^GET \/auth\//];

/** The hospital that limits this login, or null for an admin or a dispatcher of the whole service. */
export const scopeOf = ({ role, hospitalId }) => (role === 'dispatcher' && hospitalId ? hospitalId : null);

export function limitToHospital(req, res, next) {
  const isOpen = !scopeOf(req.user) || OPEN.some((route) => route.test(`${req.method} ${req.path.replace(/\/+$/, '')}`));
  next(isOpen ? undefined : new HttpError(403, 'FORBIDDEN', 'Your login is only for the calls of your hospital'));
}

export const ownerIn = (world) => (ambulanceId) => world.ambulances.find(({ id }) => id === ambulanceId)?.hospitalId ?? null;

export const canSeeCall = (user, emergency, world) => !scopeOf(user) || isCallOf(scopeOf(user), emergency, ownerIn(world));

/** How many beds another hospital has is not for this dispatcher. */
export const hideBeds = (user, list, idOf) => list.map((item) => (
  !scopeOf(user) || idOf(item) === scopeOf(user) ? item : { ...item, freeBeds: null, freeIcuBeds: null, bedsAt: null, bedsHidden: true }
));
