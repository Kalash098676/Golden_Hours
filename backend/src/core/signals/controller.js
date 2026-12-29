// One traffic signal, as a state machine:
//
//   GREEN (phase 0) -> YELLOW -> ALL_RED -> GREEN (phase 1) -> YELLOW -> ...
//
// Every change of direction goes through YELLOW and ALL_RED. There is no other
// way to reach a different green, so a corridor request cannot skip them.

import { TICKS_PER_SECOND } from '../time.js';
import { PHASE_COUNT } from './junctions.js';

export const DEFAULT_TIMINGS = { green: [30, 20], yellow: 3, allRed: 2 }; // seconds, assumed
export const MIN_GREEN_SECONDS = 5; // so that a green never just flashes

export const cycleSeconds = ({ green, yellow, allRed }) =>
  green.reduce((sum, seconds) => sum + seconds, 0) + PHASE_COUNT * (yellow + allRed);

/** @param {number} offset  seconds already passed in the cycle, so junctions differ */
export function createSignal(junctionId, { timings = DEFAULT_TIMINGS, offset = 0 } = {}) {
  let signal = {
    junctionId, timings,
    phase: 0, state: 'GREEN', ticks: 0, // ticks spent in this state
    corridorFor: null, // the ambulance this junction is being held for
    conflictKey: null, // the conflict that was logged last
  };
  for (let i = 0; i < offset * TICKS_PER_SECOND; i++) signal = stepSignal(signal);
  return signal;
}

/**
 * Moves one signal forward by one tick.
 * @param {number|null} wantedPhase  phase an ambulance needs, or null for the normal cycle
 * @param {boolean} mayCutShort      false: the ambulance can only keep a green on, never end another one early
 * @param {boolean} occupied         an ambulance is inside the junction
 */
export function stepSignal(signal, { wantedPhase = null, mayCutShort = true, occupied = false } = {}) {
  const { timings, phase, state } = signal;
  const ticks = signal.ticks + 1;
  const lasted = (seconds) => ticks >= seconds * TICKS_PER_SECOND;
  const stay = { ...signal, ticks };
  const early = wantedPhase !== null && mayCutShort;
  const change = (changes) => ({ ...signal, ticks: 0, ...changes });

  switch (state) {
    case 'GREEN': {
      if (occupied || wantedPhase === phase) return stay;
      const greenSeconds = early ? MIN_GREEN_SECONDS : timings.green[phase];
      return lasted(greenSeconds) ? change({ state: 'YELLOW' }) : stay;
    }
    case 'YELLOW':
      return lasted(timings.yellow) ? change({ state: 'ALL_RED' }) : stay;
    case 'ALL_RED': {
      if (occupied || !lasted(timings.allRed)) return stay;
      // Everything is red here, so it is safe to choose any phase next.
      return change({ state: 'GREEN', phase: early ? wantedPhase : (phase + 1) % PHASE_COUNT });
    }
    default:
      throw new Error(`Unknown signal state ${state}`);
  }
}

export const isGreenFor = (signal, phase) => signal.state === 'GREEN' && signal.phase === phase;
