// The rules for who helps whom. These functions only decide; the engine acts.

import { canDispatch } from './duty.js';
import { departure } from './movement.js';
import { secondsFrom, secondsTo } from './routing/search.js';

export const SEVERITIES = { 1: 'critical', 2: 'serious', 3: 'normal' };

/** Emergency type -> the hospital specialty it needs. */
export const SPECIALTY_FOR_TYPE = {
  cardiac: 'cardiac',
  accident: 'trauma',
  stroke: 'stroke',
  maternity: 'maternity',
  other: 'general',
};

/** Queue order: most severe first, then longest waiting, then id. */
export function compareUrgency(a, b) {
  return a.severity - b.severity || a.times.created - b.times.created || (a.id < b.id ? -1 : 1);
}

export const canTreat = (hospitals, emergencyType) =>
  hospitals.some((hospital) => hospital.specialties.includes(SPECIALTY_FOR_TYPE[emergencyType]));

/**
 * The available ambulance with the lowest road travel time to the patient. One
 * that is moving to a better waiting spot is available too.
 */
export function chooseAmbulance(graph, ambulances, patientNodeId, cost) {
  const available = ambulances.filter(canDispatch);
  if (available.length === 0) return null;
  const seconds = secondsTo(graph, patientNodeId, cost);
  return closest(available, (ambulance) => {
    const start = departure(graph, ambulance, cost);
    return start.seconds + (seconds.get(start.nodeId, start.arrivedBy) ?? Infinity);
  });
}

/** The nearest hospital, by travel time, with the right specialty and a free bed. */
export function chooseHospital(graph, hospitals, patientNodeId, emergencyType, cost) {
  const specialty = SPECIALTY_FOR_TYPE[emergencyType];
  const suitable = hospitals.filter((h) => h.freeBeds > 0 && h.specialties.includes(specialty));
  if (suitable.length === 0) return null;
  const seconds = secondsFrom(graph, patientNodeId, cost);
  return closest(suitable, ({ nodeId }) => seconds.get(nodeId) ?? Infinity);
}

function closest(candidates, timeOf) {
  let best = null;
  let bestTime = Infinity;
  for (const candidate of candidates) {
    const time = timeOf(candidate);
    if (time < bestTime || (time === bestTime && best && candidate.id < best.id)) {
      best = candidate;
      bestTime = time;
    }
  }
  return best;
}
