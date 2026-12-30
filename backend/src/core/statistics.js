// Is a difference real, or could it be luck? For pairs: the same day, once with
// each method.

import { average, round } from './experiment.js';
import { createRng } from './rng.js';

const FLIPS = 10_000;

/** The limit of Student's t distribution for a 95% interval. The normal 1.96 is too narrow for few values. */
export function tLimit(degrees) {
  const z = 1.959964;
  return z + (z ** 3 + z) / (4 * degrees) + (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * degrees ** 2)
    + (3 * z ** 7 + 19 * z ** 5 + 17 * z ** 3 - 15 * z) / (384 * degrees ** 3);
}

/**
 * How often chance alone would give an average at least this far from zero. If
 * both methods were equal, every difference could as well have the other sign.
 * So we flip the signs at random many times and count. No assumption about the
 * shape of the data is needed.
 */
export function signFlipTest(differences, seed = 1) {
  const rng = createRng(seed);
  const size = (values) => Math.abs(values.reduce((sum, value) => sum + value, 0));
  const seen = size(differences) - 1e-9;
  let extreme = 0;
  for (let i = 0; i < FLIPS; i++) {
    if (size(differences.map((value) => (rng.next() < 0.5 ? value : -value))) >= seen) extreme += 1;
  }
  return (extreme + 1) / (FLIPS + 1); // the data itself is one of the possibilities, so never zero
}

/** Average difference, its 95% interval, a p-value, and on how many days it was better or worse. */
export function comparePairs(differences) {
  const mean = average(differences);
  const variance = differences.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (differences.length - 1);
  const margin = tLimit(differences.length - 1) * Math.sqrt(variance / differences.length);
  return {
    mean: round(mean),
    confidence95: [round(mean - margin), round(mean + margin)],
    p: signFlipTest(differences),
    better: differences.filter((value) => value > 0).length,
    worse: differences.filter((value) => value < 0).length,
  };
}

/**
 * Holm's correction. With many tests some look good by luck, so the smallest
 * p-value is multiplied by the number of tests, the next one by one less, and so on.
 */
export function correctForMany(pValues) {
  const order = pValues.map((p, i) => ({ p, i })).sort((a, b) => a.p - b.p);
  const corrected = [];
  let largest = 0;
  order.forEach(({ p, i }, rank) => {
    largest = Math.max(largest, Math.min(1, p * (order.length - rank)));
    corrected[i] = largest;
  });
  return corrected;
}
