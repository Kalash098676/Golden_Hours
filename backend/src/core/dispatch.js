// The rules for who helps whom. These functions only decide; the engine acts.

import { secondsFrom, secondsTo } from './routing/search.js';

export const SEVERITIES = { 1: 'critical', 2: 'serious', 3: 'minor' };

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

/** The available ambulance with the lowest road travel time to the patient. */
export function chooseAmbulance(graph, ambulances, patientNodeId, cost) {
  const available = ambulances.filter((ambulance) => ambulance.status === 'AVAILABLE');
  if (available.length === 0) return null;
  const seconds = secondsTo(graph, patientNodeId, cost);
  return closest(available, seconds);
}

/** The nearest hospital, by travel time, with the right specialty and a free bed. */
export function chooseHospital(graph, hospitals, patientNodeId, emergencyType, cost) {
  const specialty = SPECIALTY_FOR_TYPE[emergencyType];
  const suitable = hospitals.filter((h) => h.freeBeds > 0 && h.specialties.includes(specialty));
  if (suitable.length === 0) return null;
  return closest(suitable, secondsFrom(graph, patientNodeId, cost));
}

function closest(candidates, seconds) {
  let best = null;
  for (const candidate of candidates) {
    const time = seconds.get(candidate.nodeId) ?? Infinity;
    const bestTime = best ? seconds.get(best.nodeId) : Infinity;
    if (time < bestTime || (time === bestTime && best && candidate.id < best.id)) best = candidate;
  }
  return best;
}
