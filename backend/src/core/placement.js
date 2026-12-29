// Where should free ambulances wait? Chooses spots that minimise the average
// predicted drive time to patients. It looks at driving time only: red lights
// are not included, so the result is always checked with full simulated trips.

import { canDispatch } from './duty.js';
import { secondsTo } from './routing/search.js';
import { travelTimesNow } from './traffic/travelTimes.js';

/** Every place is equally likely to need help. An assumption, not real call data. */
export const UNIFORM_DEMAND = () => 1;

/** Drive-time bands for the map, in seconds. */
export const COVERAGE_LIMITS = [120, 240];

/**
 * Possible patients spread over the whole map: every n-th road node.
 * @param {(nodeId: string) => number} weightOf  how likely a call is there
 */
export function demandAt(graph, { clock, every = 10, weightOf = UNIFORM_DEMAND }) {
  return [...graph.nodes.keys()]
    .filter((_, i) => i % every === 0)
    .map((nodeId) => ({ nodeId, clock, weight: weightOf(nodeId) }));
}

/**
 * How long it takes to reach each patient from everywhere, in the traffic of
 * the patient's own hour and day type. One backwards search per patient.
 * @param {{ nodeId: string, clock: object, weight?: number }[]} patients
 */
export function driveTimes(graph, patients, congestion = []) {
  return patients.map(({ nodeId, clock, weight = 1 }) => ({
    nodeId,
    weight,
    seconds: secondsTo(graph, nodeId, travelTimesNow(graph, { clock, simTime: 0, congestion })),
  }));
}

/** The drive from the closest spot. Infinity when no spot is given. */
const closestSeconds = ({ seconds }, spots) => Math.min(...spots.map((id) => seconds.get(id) ?? Infinity));

/** Weighted average drive time when ambulances wait at these spots. */
export function averageDrive(rows, spots) {
  const total = rows.reduce((sum, { weight }) => sum + weight, 0);
  return rows.reduce((sum, row) => sum + row.weight * closestSeconds(row, spots), 0) / total;
}

/**
 * Picks the best spots: first greedily, one at a time, then by swapping single
 * spots as long as that helps. Finds a very good answer, but does not prove
 * that it is the best one possible.
 * @param {string[]} fixed  spots that are taken already and stay where they are
 * @returns {{ spots: string[], averageSeconds: number }}
 */
export function chooseSpots(rows, candidates, count, fixed = []) {
  if (candidates.length < count) throw new Error('There are fewer possible spots than ambulances');
  // Plain arrays, because this compares millions of times.
  const table = candidates.map((id) => Float64Array.from(rows, ({ seconds }) => seconds.get(id) ?? Infinity));
  const weights = rows.map(({ weight }) => weight);
  const chosen = []; // positions in "candidates"

  const closestTo = (indexes) => {
    const best = Float64Array.from(rows, (row) => closestSeconds(row, fixed));
    for (const index of indexes) table[index].forEach((value, row) => { if (value < best[row]) best[row] = value; });
    return best;
  };
  /** The candidate that lowers the total most, when "best" is what the other spots offer. */
  const bestAddition = (best) => {
    let winner = { index: -1, total: Infinity };
    for (let index = 0; index < table.length; index++) {
      if (chosen.includes(index)) continue;
      let total = 0;
      for (let row = 0; row < weights.length; row++) total += weights[row] * Math.min(best[row], table[index][row]);
      if (total < winner.total) winner = { index, total };
    }
    return winner;
  };

  let current = Infinity;
  while (chosen.length < count) {
    const { index, total } = bestAddition(closestTo(chosen));
    chosen.push(index);
    current = total;
  }
  for (let improved = true; improved;) {
    improved = false;
    for (let i = 0; i < count; i++) {
      const { index, total } = bestAddition(closestTo(chosen.filter((_, other) => other !== i)));
      if (index === -1 || total >= current - 1e-6) continue;
      chosen[i] = index;
      current = total;
      improved = true;
    }
  }
  const spots = chosen.map((index) => candidates[index]);
  return { spots, averageSeconds: averageDrive(rows, [...spots, ...fixed]) };
}

/** Which patients are reached within each limit, as shares of all calls. */
export function coverageShares(rows, spots) {
  const total = rows.reduce((sum, { weight }) => sum + weight, 0);
  return COVERAGE_LIMITS.map((limit) => (
    rows.reduce((sum, row) => sum + (closestSeconds(row, spots) < limit ? row.weight : 0), 0) / total
  ));
}

/** A move has to shorten the average drive by at least this much, or it is not worth the trip. */
export const MIN_GAIN_SECONDS = 15;

/** Where a free ambulance will wait: its goal if it is already moving there. */
export const waitingSpot = (graph, { nodeId, route }) =>
  (route?.edgeIds.length > 0 ? graph.edges.get(route.edgeIds.at(-1)).to : nodeId);

/**
 * When some ambulances are busy: the single move of a parked, free ambulance
 * that closes the gap best, or null if no move is worth it.
 */
export function suggestMove(graph, ambulances, rows, candidates, minGainSeconds = MIN_GAIN_SECONDS) {
  const free = ambulances.filter(canDispatch);
  if (free.length === 0 || free.length === ambulances.length) return null;
  const spots = free.map((ambulance) => waitingSpot(graph, ambulance));
  const beforeSeconds = averageDrive(rows, spots);
  let best = null;
  free.forEach((ambulance, i) => {
    if (ambulance.route) return; // let it finish the move it is on
    const others = spots.filter((_, other) => other !== i);
    const move = chooseSpots(rows, candidates, 1, others);
    if (!best || move.averageSeconds < best.afterSeconds) {
      best = { ambulanceId: ambulance.id, code: ambulance.code, nodeId: move.spots[0], beforeSeconds, afterSeconds: move.averageSeconds };
    }
  });
  return best && beforeSeconds - best.afterSeconds >= minGainSeconds ? best : null;
}
