// Decides if one reading of a phone can be trusted. GPS between buildings is
// often wrong for a moment, and a slow network delivers old places late.

import { distanceMeters } from './geo.js';

export const STEP_READINGS = 3; // this many good readings in a row finish a step of a trip
const WORST_ACCURACY_M = 100; // rougher than this says nothing about the road
const STEP_ACCURACY_M = 50; // rougher readings move the ambulance on the map, but finish no step
const MAX_AGE_SECONDS = 15;
const MAX_SPEED_MPS = 50; // 180 km/h
const SETTLED_READINGS = 3; // so many "impossible" places that agree: the old place was the wrong one

export const IGNORED = {
  INACCURATE: 'The GPS of this phone is too inaccurate right now. Waiting for a better reading.',
  OLD: 'This place is too old. Waiting for a new one.',
  OUT_OF_ORDER: 'A newer place has already arrived.',
  JUMP: 'The GPS of this phone jumped to another place. Waiting until it is stable.',
};

const isPossible = (from, to) => {
  const seconds = Math.max(1, (to.capturedAt - from.capturedAt) / 1000);
  return distanceMeters(from.position, to.position) - from.accuracy - to.accuracy <= MAX_SPEED_MPS * seconds;
};

/**
 * @param {object|null} last  what is known from the readings before. Null: the phone was silent, so nothing is compared.
 * @param {number[]} position
 * @param {object} quality    { accuracy, capturedAt, ageSeconds, sequence }. Accuracy in metres, capturedAt in ms by the
 *   clock of the phone. A page from before there was quality sends none, and then every reading counts.
 *   heardAt: when this place was true, in ms by the clock of the server. speedKmh and heading (degrees from north) are
 *   only shown to people, nothing is decided with them. source: PHONE or TRACKER, also only to show
 * @returns {{ ignored?: string, repeated?: boolean, gps: object }}  gps: what to remember for the next reading
 */
export function judgeReading(last, position, { accuracy = 0, capturedAt = null, ageSeconds = 0, sequence = null, heardAt, speedKmh = null, heading = null, source }) {
  const reading = { position, accuracy, capturedAt, sequence, ...(heardAt !== undefined && { heardAt, speedKmh, heading }), ...(source && { source }) };
  const ignore = (ignored, changes) => ({ ignored, gps: { ...last, ...changes } });
  if (accuracy > WORST_ACCURACY_M) return ignore('INACCURATE');
  if (ageSeconds > MAX_AGE_SECONDS) return ignore('OLD');
  const isCompared = last?.position && last.capturedAt !== null && capturedAt !== null;
  if (isCompared) {
    if (sequence <= last.sequence || capturedAt < last.capturedAt) return ignore('OUT_OF_ORDER');
    if (capturedAt === last.capturedAt) return { repeated: true, gps: { ...last, sequence } };
    if (!isPossible(last, reading)) {
      const agrees = last.elsewhere && isPossible(last.elsewhere, reading);
      const elsewhere = { ...reading, count: agrees ? last.elsewhere.count + 1 : 1 };
      if (elsewhere.count < SETTLED_READINGS) return ignore('JUMP', { elsewhere });
      return { gps: { ...reading, near: 0, away: 0 } };
    }
  }
  return { gps: { ...reading, near: last?.near ?? 0, away: last?.away ?? 0 } };
}

/** Counts how often in a row the ambulance was at its goal, or away from where the crew stopped. */
export function countSteps(gps, { isNear, isAway }) {
  const isExact = gps.accuracy <= STEP_ACCURACY_M;
  return { ...gps, near: isExact && isNear ? gps.near + 1 : 0, away: isExact && isAway ? gps.away + 1 : 0 };
}
