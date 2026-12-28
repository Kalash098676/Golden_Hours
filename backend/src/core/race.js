// A race runs the same emergency in two separate worlds: one with normal
// signals and one with the green corridor. Everything else is identical, so
// any difference in time comes from the signals.

import { createEmergency, createWorld, DEFAULT_CORRIDOR, tick } from './engine.js';
import { createRng } from './rng.js';
import { cycleSeconds, DEFAULT_TIMINGS } from './signals/controller.js';

export const SIDES = ['normal', 'corridor'];
const EMERGENCY_ID = 'race';

/**
 * @param {number} input.seed  decides where each signal is in its cycle at the start
 * @param {object[]} input.signals  { junctionId, timings }
 */
export function createRace(graph, input) {
  const { seed, nodeId, type, severity, ambulances, hospitals, signals = [], clock, congestion = [], thresholdSeconds } = input;
  const rng = createRng(seed);
  const timings = new Map(signals.map((signal) => [signal.junctionId, signal.timings]));
  const startingSignals = graph.junctions.list.map(({ id }) => {
    const chosen = timings.get(id) ?? DEFAULT_TIMINGS;
    return { junctionId: id, timings: chosen, offset: rng.int(0, cycleSeconds(chosen) - 1) };
  });

  const makeWorld = (enabled) => {
    const world = {
      ...createWorld(graph, {
        ambulances, hospitals, signals: startingSignals,
        corridor: { enabled, thresholdSeconds: thresholdSeconds ?? DEFAULT_CORRIDOR.thresholdSeconds },
      }),
      // Traffic stays as it is at the start. Otherwise the slower side could
      // reach a new hour first and drive in different traffic.
      fixedTraffic: true,
      congestion,
    };
    if (clock) world.clock = clock;
    return createEmergency(graph, world, { id: EMERGENCY_ID, type, severity, nodeId }).world;
  };
  return {
    worlds: { normal: makeWorld(false), corridor: makeWorld(true) },
    results: { normal: null, corridor: null },
  };
}

/** Moves both sides forward by one tick. A side that has finished stays still. */
export function stepRace(graph, race) {
  const worlds = { ...race.worlds };
  const results = { ...race.results };
  for (const side of SIDES) {
    if (results[side]) continue;
    const { world, events } = tick(graph, worlds[side]);
    worlds[side] = world;
    const done = events.find(({ emergency }) => emergency?.status === 'COMPLETED');
    if (done) results[side] = summarise(done.emergency);
  }
  return { worlds, results };
}

export const isRaceFinished = ({ results }) => SIDES.every((side) => results[side]);

function summarise({ times, secondsAtRed, routes, ambulanceId, hospitalName }) {
  return {
    totalSeconds: times.atHospital - times.created,
    responseSeconds: times.atPatient - times.created,
    secondsAtRed,
    ambulanceId,
    hospitalName,
    edgeIds: routes.map((route) => route.edgeIds),
  };
}
