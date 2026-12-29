// How much help an ambulance gets from the signals. This is the only place that
// decides it, so the live map, the races, the demo and the experiments agree.
//
// FULL     Lights turn green early. The other road can lose green time, but always
//          keeps its minimum green, yellow and all-red.
// LIMITED  A green light stays on for the ambulance. The other road always gets its
//          normal green time first, so its green is never cut short.
// NONE     Signals follow their normal cycle.

export const FULL = 'FULL';
export const LIMITED = 'LIMITED';
export const NONE = 'NONE';

const BY_SEVERITY = { 1: FULL, 2: LIMITED, 3: NONE };

/**
 * @param {boolean} corridor.sameForAll  the old rule, a full corridor for everyone. Only the cost experiment uses it.
 * @returns {string|null}  null when the corridor is switched off
 */
export function priorityFor(severity, { enabled, sameForAll = false }) {
  if (!enabled) return null;
  return sameForAll ? FULL : BY_SEVERITY[severity];
}
