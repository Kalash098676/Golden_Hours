// How long red lights will probably hold an ambulance up. An estimate from the
// timings only: it does not know what the lights show when the ambulance arrives.

import { cycleSeconds } from './controller.js';
import { FULL } from './policy.js';

/**
 * The average wait of someone who arrives at a random moment: the chance of
 * finding no green, times half of the time without green.
 */
export function averageWait(timings, phase) {
  const cycle = cycleSeconds(timings);
  const notGreen = cycle - timings.green[phase];
  return (notGreen * notGreen) / (2 * cycle);
}

/**
 * @param {string[]} edgeIds   the roads that still lie ahead
 * @param {string|null} priority  FULL turns lights green in time, so it counts as no wait
 * @returns {{ signals: number, seconds: number }}
 */
export function signalDelay(graph, signals, edgeIds, priority) {
  const byJunction = new Map(signals.map((signal) => [signal.junctionId, signal]));
  const passed = new Set();
  let seconds = 0;
  for (const id of edgeIds.slice(0, -1)) { // the trip ends on the last road, so nothing is crossed there
    const entry = graph.junctions.entries.get(id);
    if (!entry || passed.has(entry.junctionId)) continue;
    passed.add(entry.junctionId);
    if (priority !== FULL) seconds += averageWait(byJunction.get(entry.junctionId).timings, entry.phase);
  }
  return { signals: passed.size, seconds };
}
