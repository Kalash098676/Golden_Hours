// What a map shows about a whole trip: the road to the patient, then the road to the hospital, and every signal on the
// way. Pure. Only for the simulation: with real ambulances no signal is ever shown.

import { junctionsAhead } from './signals/corridor.js';
import { isGreenFor } from './signals/controller.js';
import { isLost } from './duty.js';
import { pathGeometry } from './routing/graph.js';
import { astar } from './routing/search.js';
import { travelTimesNow } from './traffic/travelTimes.js';

const WHOLE_ROUTE = Infinity; // seconds
const MOST_LIGHTS = 12;

/** The fastest road from the patient to the chosen hospital, by time. Null before a hospital is chosen, and once the patient is on the way. */
export function wayToHospital(graph, world, emergency) {
  if (!['TO_PATIENT', 'ON_SCENE'].includes(emergency.status)) return null;
  const hospital = world.hospitals.find(({ id }) => id === emergency.hospitalId);
  if (!hospital) return null;
  const path = astar(graph, emergency.nodeId, hospital.nodeId, travelTimesNow(graph, world));
  return path && { hospitalId: hospital.id, edgeIds: path.edgeIds, seconds: path.seconds, meters: path.meters };
}

const signalsOn = (graph, edgeIds) => {
  const found = new Set();
  // The last road ends at the goal, so nothing is crossed there.
  for (const id of edgeIds.slice(0, -1)) {
    const entry = graph.junctions.entries.get(id);
    if (entry) found.add(entry.junctionId);
  }
  return [...found].map((id) => { const { name, position } = graph.junctions.byId.get(id); return { id, name, position }; });
};

/**
 * @param {object | null} next  from wayToHospital()
 * @returns {object}  `signals` in the order of the drive, first those of the current road
 */
export function tripView(graph, emergency, ambulance, next) {
  const { route } = ambulance;
  return {
    ambulanceId: ambulance.id, emergencyId: emergency.id, hospitalId: emergency.hospitalId, hospitalName: emergency.hospitalName,
    toHospital: next && { path: pathGeometry(graph, next.edgeIds), seconds: Math.round(next.seconds), meters: Math.round(next.meters) },
    signals: route ? signalsOn(graph, route.edgeIds) : [],
    laterSignals: next ? signalsOn(graph, next.edgeIds) : [],
  };
}

/** The simulated signals ahead of an ambulance: [junction id, seconds until it is there, its light, if it is green for this ambulance on purpose]. */
export function lightsAhead(graph, world, ambulance, cost) {
  if (world.realTime || !ambulance.route || !ambulance.emergencyId || isLost(ambulance)) return [];
  return junctionsAhead(graph, ambulance.route, WHOLE_ROUTE, cost).slice(0, MOST_LIGHTS).map(({ junctionId, phase, etaSeconds }) => {
    const signal = world.signals.find((item) => item.junctionId === junctionId);
    const colour = isGreenFor(signal, phase) ? 'GREEN' : signal.state === 'YELLOW' && signal.phase === phase ? 'YELLOW' : 'RED';
    return [junctionId, Math.ceil(etaSeconds), colour, signal.corridorFor === ambulance.id];
  });
}
