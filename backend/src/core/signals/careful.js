// Real ambulances often do not wait for green. They slow down, go around the
// queue and cross carefully. This gives a stricter baseline for the corridor.

import { lanesOf } from './queues.js';

// Assumptions, not measurements:
export const CHECK_SECONDS = 5; // almost stopping at a red light, and looking
export const PAST_QUEUE_MPS = 15 / 3.6; // speed beside waiting vehicles
export const VEHICLE_LENGTH_M = 7; // with the gap to the next one

/**
 * Extra time to pass a signal carefully. Driving the length of the queue at the
 * road's normal speed is already part of the trip, so only the rest counts.
 */
export function carefulSeconds(edge, { waiting, isGreen, normalMps }) {
  const queueMeters = (waiting * VEHICLE_LENGTH_M) / lanesOf(edge);
  const slower = Math.max(0, queueMeters / PAST_QUEUE_MPS - queueMeters / normalMps);
  return slower + (isGreen ? 0 : CHECK_SECONDS);
}
