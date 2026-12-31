// Finds calls that may be about the same patient. It only warns: two patients
// can be close to each other, so nothing is ever merged by itself.

import { distanceMeters } from './geo.js';

const NEAR_M = 150;
const RECENT_SECONDS = 1800;

/**
 * Open calls near this place from the last half hour, nearest first.
 * @param {(emergency: object) => boolean} [isVisible]  may this user know about the call?
 */
export function nearbyCalls(world, position, isVisible = () => true) {
  return world.emergencies
    .filter(isVisible)
    .map(({ id, type, severity, status, pin, position: crossing, times }) => ({
      id, type, severity, status, meters: Math.round(distanceMeters(position, pin ?? crossing)), secondsAgo: Math.round(world.simTime - times.created),
    }))
    .filter(({ meters, secondsAgo }) => meters <= NEAR_M && secondsAgo <= RECENT_SECONDS)
    .sort((a, b) => a.meters - b.meters);
}

/** Was this call made by the same request? The driver may have changed the severity since then. */
export const isSameRequest = (call, { type, severity, position, by }) => (
  call.type === type && (call.severityLog?.[0]?.from ?? call.severity) === severity
  && (call.createdBy ?? by) === by && (!call.pin || call.pin.every((value, i) => value === position[i]))
);
