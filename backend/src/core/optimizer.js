// Chooses waiting spots for one objective, with several search methods, so that
// they can be compared. All parts of the objective are in seconds; lower is better:
//
//   response      expected drive to a patient. The closest ambulance may be busy
//                 (that is its workload), then the second closest drives, and so on.
//   gaps          60 s x the share of expected calls that are more than 4 minutes away
//   fairness      a tenth of the average response in the worst served tenth of the
//                 area, so that quiet areas are not given up
//
// What moving costs is added when a move is decided, see redeploy.js.

export const GAP_LIMIT = 240;
export const FULL_OBJECTIVE = { gapSeconds: 60, fairShare: 0.1 };
/** From the call until the ambulance is free again, on average. Measured in the day experiment. */
export const BUSY_SECONDS = 480;

/** How likely it is that a certain ambulance is busy, from the expected calls. */
export const busyShare = (callsPerHour, ambulances) => Math.min(0.8, (callsPerHour * BUSY_SECONDS) / 3600 / ambulances);

/**
 * Returns a function: list of positions in "candidates" -> objective in seconds.
 * @param {number} settings.busy  0 to 1, see busyShare. 0 means that the closest is always free.
 */
export function createObjective({ table, weights, places }, { busy = 0, gapSeconds = 0, fairShare = 0 }) {
  const rows = weights.length;
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  const totalPlaces = places.reduce((sum, count) => sum + count, 0);
  const expected = new Float64Array(rows);
  const order = Array.from({ length: rows }, (_, i) => i);
  return function objective(spots) {
    const times = new Float64Array(spots.length);
    let response = 0;
    let gaps = 0;
    for (let row = 0; row < rows; row++) {
      for (let i = 0; i < spots.length; i++) { // sorted while inserting: there are only a few
        const value = table[spots[i]][row];
        let j = i;
        for (; j > 0 && times[j - 1] > value; j--) times[j] = times[j - 1];
        times[j] = value;
      }
      let left = 1;
      let sum = 0;
      for (let i = 0; i < times.length; i++) {
        const share = i === times.length - 1 ? left : left * (1 - busy);
        sum += share * times[i];
        left -= share;
      }
      expected[row] = sum;
      response += weights[row] * sum;
      if (times[0] > GAP_LIMIT) gaps += weights[row];
    }
    let total = (response + gapSeconds * gaps) / totalWeight;
    if (fairShare > 0) {
      order.sort((a, b) => expected[b] - expected[a]);
      let counted = 0;
      let worst = 0;
      for (let i = 0; counted < totalPlaces / 10; i++) {
        worst += expected[order[i]] * places[order[i]];
        counted += places[order[i]];
      }
      total += (fairShare * worst) / counted;
    }
    return total;
  };
}

/** One ambulance after the other, each at the spot that helps most. */
export function greedy(objective, size, count) {
  const chosen = [];
  while (chosen.length < count) chosen.push(bestFor(objective, size, chosen, chosen.length).index);
  return chosen;
}

function bestFor(objective, size, spots, position) {
  const trial = [...spots];
  let best = { index: -1, value: Infinity };
  for (let index = 0; index < size; index++) {
    if (spots.includes(index)) continue;
    trial[position] = index;
    const value = objective(trial);
    if (value < best.value) best = { index, value };
  }
  return best;
}

/** Moves one ambulance at a time to its best spot, until no single move helps. */
export function swapUntilBest(objective, size, start) {
  const spots = [...start];
  let value = objective(spots);
  for (let improved = true; improved;) {
    improved = false;
    for (let i = 0; i < spots.length; i++) {
      const best = bestFor(objective, size, spots, i);
      if (best.value >= value - 1e-6) continue;
      spots[i] = best.index;
      value = best.value;
      improved = true;
    }
  }
  return spots;
}

/** Random moves. Bad ones are accepted often at first and hardly ever at the end. */
export function anneal(objective, size, count, rng, steps = 20_000) {
  let spots = distinct(size, count, rng);
  let value = objective(spots);
  let best = { spots, value };
  for (let step = 0; step < steps; step++) {
    const heat = 30 * (0.01 / 30) ** (step / steps);
    const next = spots.with(rng.int(0, count - 1), rng.int(0, size - 1));
    if (new Set(next).size < count) continue;
    const nextValue = objective(next);
    if (nextValue < value || rng.next() < Math.exp((value - nextValue) / heat)) [spots, value] = [next, nextValue];
    if (value < best.value) best = { spots, value };
  }
  return best.spots;
}

/** A population of plans: good ones are mixed, and sometimes one spot changes at random. */
export function evolve(objective, size, count, rng, { population = 100, generations = 200 } = {}) {
  const rate = (spots) => ({ spots, value: objective(spots) });
  let group = Array.from({ length: population }, () => rate(distinct(size, count, rng)));
  const parent = () => {
    const [a, b, c] = [rng.pick(group), rng.pick(group), rng.pick(group)];
    return [a, b, c].reduce((best, each) => (each.value < best.value ? each : best)).spots;
  };
  for (let i = 0; i < generations; i++) {
    group.sort((a, b) => a.value - b.value);
    const next = group.slice(0, 5); // the best survive
    while (next.length < population) {
      const pool = [...new Set([...parent(), ...parent()])];
      const child = [];
      while (child.length < count) child.push(...pool.splice(rng.int(0, pool.length - 1), 1));
      if (rng.next() < 0.4) {
        const index = rng.int(0, size - 1);
        if (!child.includes(index)) child[rng.int(0, count - 1)] = index;
      }
      next.push(rate(child));
    }
    group = next;
  }
  return group.reduce((best, each) => (each.value < best.value ? each : best)).spots;
}

function distinct(size, count, rng) {
  const spots = new Set();
  while (spots.size < count) spots.add(rng.int(0, size - 1));
  return [...spots];
}

/** The method in use: the comparison in docs/optimizer.json shows why. */
export const chooseBest = (objective, size, count) => swapUntilBest(objective, size, greedy(objective, size, count));
