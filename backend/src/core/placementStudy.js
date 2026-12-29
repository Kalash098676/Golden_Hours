// The four-way comparison: corridor or not, planned spots or not. Every case
// meets the same patients under the same conditions, so differences are paired.

import { SPECIALTY_FOR_TYPE } from './dispatch.js';
import { average, meanWithMargin, quantile, round, SAME_SECONDS } from './experiment.js';
import { createRng } from './rng.js';

/**
 * Two separate groups of patients. No place appears twice, so spots are never
 * tested on a patient who helped to choose them.
 */
export function planPatients(graph, { planning, testing, seed }) {
  const rng = createRng(seed);
  const nodeIds = [...graph.nodes.keys()];
  if (planning + testing > nodeIds.length) throw new Error(`There are only ${nodeIds.length} places`);
  for (let i = nodeIds.length - 1; i > 0; i--) { // shuffle
    const j = rng.int(0, i);
    [nodeIds[i], nodeIds[j]] = [nodeIds[j], nodeIds[i]];
  }
  const types = Object.keys(SPECIALTY_FOR_TYPE);
  const patients = nodeIds.slice(0, planning + testing).map((nodeId, i) => ({
    seed: i + 1,
    nodeId,
    type: rng.pick(types),
    severity: 1,
    clock: { dayType: rng.pick(['weekday', 'weekend']), startSeconds: rng.int(0, 23) * 3600 },
  }));
  return { planning: patients.slice(0, planning), testing: patients.slice(planning) };
}

/** Averages and the slow end: 9 of 10 trips are faster than the 90th percentile. */
export function describeTrips(trips) {
  const describe = (key) => {
    const values = trips.map((trip) => trip[key]).sort((a, b) => a - b);
    return { mean: round(average(values)), p90: round(quantile(values, 0.9)) };
  };
  return { total: describe('totalSeconds'), response: describe('responseSeconds') };
}

/** Compares two lists of trips for the same patients. Positive means "after" is faster. */
export function compareTrips(before, after) {
  const compare = (key) => {
    const saved = before.map((trip, i) => trip[key] - after[i][key]);
    const { mean, margin } = meanWithMargin(saved);
    return {
      meanSaved: round(mean),
      confidence95: [round(mean - margin), round(mean + margin)],
      faster: saved.filter((value) => value >= SAME_SECONDS).length,
      same: saved.filter((value) => Math.abs(value) < SAME_SECONDS).length,
      slower: saved.filter((value) => value <= -SAME_SECONDS).length,
    };
  };
  return { total: compare('totalSeconds'), response: compare('responseSeconds') };
}

/** For several layouts: each patient's average trip over all of them. */
export function averageTrips(layouts) {
  return layouts[0].map((_, patient) => ({
    totalSeconds: average(layouts.map((trips) => trips[patient].totalSeconds)),
    responseSeconds: average(layouts.map((trips) => trips[patient].responseSeconds)),
  }));
}
