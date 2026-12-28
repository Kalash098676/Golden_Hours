// Runs one race and writes down what happened, so a web page can play it back
// without a server. Positions are saved once per simulated second.

import { locateOnEdge } from './movement.js';
import { createRace, isRaceFinished, SIDES, stepRace } from './race.js';
import { TICKS_PER_SECOND } from './time.js';

const LIGHT_DISTANCE_M = 8;
const DIGITS = 5; // about 1 m, and much smaller than the full numbers
const round = (value) => Number(value.toFixed(DIGITS));
export const roundPosition = (position) => position.map(round);

/**
 * @returns {{ normal: object, corridor: object }} for each side:
 *   track:  one [lat, lon] per second
 *   phases: what the ambulance was doing, as { kind, from, to } in seconds
 *   lights: signals on its route, as { position, changes: [[second, colour], ...] }
 */
export function recordRace(graph, input) {
  let race = createRace(graph, input);
  const recorders = Object.fromEntries(SIDES.map((side) => [side, createRecorder(graph)]));
  while (!isRaceFinished(race)) {
    const running = SIDES.filter((side) => !race.results[side]);
    race = stepRace(graph, race);
    for (const side of running) recorders[side].add(race.worlds[side]);
  }
  return Object.fromEntries(SIDES.map((side) => [side, recorders[side].finish(race.results[side])]));
}

function createRecorder(graph) {
  const track = [];
  const phases = [];
  const changes = new Map([...graph.junctions.entries.keys()].map((edgeId) => [edgeId, []]));
  let last = null;

  return {
    add(world) {
      const time = world.simTime;
      const { ambulanceId } = world.emergencies[0] ?? {};
      const ambulance = world.ambulances.find(({ id }) => id === ambulanceId);
      if (ambulance) {
        const kind = ambulance.atRed ? 'RED' : ambulance.status;
        if (phases.at(-1)?.kind === kind) phases.at(-1).to = time;
        else phases.push({ kind, from: phases.at(-1)?.to ?? 0, to: time });
        last = ambulance.position;
      }
      if (last && world.tick % TICKS_PER_SECOND === 0) track.push(roundPosition(last));

      const signals = new Map(world.signals.map((signal) => [signal.junctionId, signal]));
      for (const [edgeId, { junctionId, phase }] of graph.junctions.entries) {
        const colour = colourFor(signals.get(junctionId), phase);
        const seen = changes.get(edgeId);
        if (seen.at(-1)?.[1] !== colour) seen.push([time, colour]);
      }
    },
    finish({ edgeIds, totalSeconds, responseSeconds, secondsAtRed }) {
      phases.at(-1).to = totalSeconds;
      const onRoute = [...new Set(edgeIds.flat())].filter((edgeId) => graph.junctions.entries.has(edgeId));
      return {
        totalSeconds, responseSeconds, secondsAtRed, track, phases,
        lights: onRoute.map((edgeId) => {
          const edge = graph.edges.get(edgeId);
          const { position } = locateOnEdge(edge, Math.max(0, edge.length - LIGHT_DISTANCE_M));
          return { position: roundPosition(position), changes: changes.get(edgeId) };
        }),
      };
    },
  };
}

function colourFor({ phase, state }, approachPhase) {
  if (state === 'ALL_RED' || phase !== approachPhase) return 'red';
  return state === 'YELLOW' ? 'yellow' : 'green';
}
