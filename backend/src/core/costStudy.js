// What does the green corridor cost other drivers? Runs one patient under
// several rules, with the same queues at the signals at the start.

import { tick } from './engine.js';
import { average, meanWithMargin, round } from './experiment.js';
import { tripWorld } from './race.js';
import { cycleSeconds, stepSignal } from './signals/controller.js';
import { createQueues, stepQueues } from './signals/queues.js';
import { TICKS_PER_SECOND } from './time.js';

/** After the slowest trip, queues get this long to return to normal. */
export const RECOVERY_SECONDS = 600;

/** The recommended lead time is the shortest one with this share of the largest saving. */
export const ENOUGH_SHARE = 0.9;

/**
 * Everyone is measured until the same moment, otherwise a longer trip would
 * also count more ordinary waiting.
 * @param {{ leadSeconds: number|null, careful: boolean, severity?: number, sameForAll?: boolean }[]} rules
 *   leadSeconds null = normal signals; severity replaces the patient's own; sameForAll = full corridor for everyone
 * @returns {{ totalSeconds: number, responseSeconds: number, redsPassed: number, delaySeconds: number }[]}
 *   delaySeconds: waiting of all other vehicles together
 */
export function runRules(graph, input, rules, { trafficFactor = 1, recoverySeconds = RECOVERY_SECONDS } = {}) {
  let queues;
  const trips = [];
  for (const { leadSeconds, careful, severity = input.severity, sameForAll = false } of rules) {
    // Careful driving only matters at a stop. Without one, the trip is the same.
    const same = trips.find((trip) => careful && trip.leadSeconds === leadSeconds && trip.severity === severity && trip.sameForAll === sameForAll && trip.done.secondsAtRed === 0);
    if (same) {
      trips.push(same);
      continue;
    }
    const start = tripWorld(graph, { ...input, severity }, { enabled: leadSeconds !== null, thresholdSeconds: leadSeconds ?? 0, sameForAll });
    queues ??= createQueues(graph, start, trafficFactor);
    trips.push({ leadSeconds, severity, sameForAll, ...runTrip(graph, { ...start, queues, carefulAtRed: careful }) });
  }
  const end = Math.max(...trips.map(({ world }) => world.tick)) + recoverySeconds * TICKS_PER_SECOND;
  const delays = new Map([...new Set(trips)].map((trip) => [trip, delayUntil(graph, trip.world, end)]));
  return trips.map((trip) => ({
    totalSeconds: trip.done.times.atHospital - trip.done.times.created,
    responseSeconds: trip.done.times.atPatient - trip.done.times.created,
    redsPassed: trip.done.redsPassed ?? 0,
    delaySeconds: delays.get(trip),
  }));
}

function runTrip(graph, world) {
  for (;;) {
    const result = tick(graph, world);
    world = result.world;
    const done = result.events.find(({ emergency }) => emergency?.status === 'COMPLETED')?.emergency;
    if (done) return { world, done };
  }
}

/**
 * All waiting until the end. After the trip only signals and queues still
 * change, so the rest of the engine can be skipped.
 *
 * The corridor shifts the signals, so at any one moment the two cities are at
 * different points of their cycle. The average over one last whole cycle does
 * not depend on that.
 */
export function delayUntil(graph, world, endTick) {
  const cycleTicks = Math.max(...world.signals.map(({ timings }) => cycleSeconds(timings))) * TICKS_PER_SECOND;
  let { signals, queues } = world;
  let sum = 0;
  for (let i = world.tick; i < endTick + cycleTicks; i++) {
    signals = signals.map((signal) => stepSignal(signal));
    queues = stepQueues(graph, world, signals, queues);
    if (i >= endTick) sum += queues.delaySeconds;
  }
  return sum / cycleTicks;
}

/** One rule against a baseline, for the same patients in the same order. */
export function compareWithBaseline(baseline, trips) {
  const difference = (key, sign) => {
    const values = trips.map((trip, i) => sign * (trip[key] - baseline[i][key]));
    const { mean, margin } = meanWithMargin(values);
    return { mean: round(mean), confidence95: [round(mean - margin), round(mean + margin)] };
  };
  return { saved: difference('totalSeconds', -1), extraDelay: difference('delaySeconds', 1) };
}

export const averageOf = (trips, key) => round(average(trips.map((trip) => trip[key])));

/**
 * The shortest lead time that gives most of the possible saving. A longer one
 * holds up more people for little gain.
 * @param {{ leadSeconds: number, savedSeconds: number }[]} options
 * @returns {number|null}  null if no lead time saves anything
 */
export function recommendLead(options) {
  const most = Math.max(...options.map(({ savedSeconds }) => savedSeconds));
  if (most <= 0) return null;
  return options.toSorted((a, b) => a.leadSeconds - b.leadSeconds)
    .find(({ savedSeconds }) => savedSeconds >= most * ENOUGH_SHARE).leadSeconds;
}
