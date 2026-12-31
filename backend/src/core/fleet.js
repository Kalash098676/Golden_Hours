// Changes an admin can make to ambulances and hospitals during a run. Each
// one returns a new world and refuses anything that would break a live trip.

import { RuleError } from './errors.js';
import { getNode } from './routing/graph.js';

/** Without a driver the simulator runs an ambulance, see duty.js. */
export function newAmbulance(graph, {
  id, code, nodeId, hospitalId = null, duty = 'SIMULATED', mode = duty === 'SIMULATED' ? 'DEMO' : null, fresh = false, radio = false, level,
}) {
  const node = getNode(graph, nodeId, `Ambulance ${code}`);
  return {
    id, code, status: 'AVAILABLE', emergencyId: null, nodeId, route: null,
    position: [node.lat, node.lon], heading: 0, speedKmh: 0, atRed: false,
    hospitalId, duty, mode, fresh,
    ...(radio && { radio }), // its crew has no phone with this page, see offers.js
    ...(level !== undefined && { level }), // what is on board, only with real ambulances, see suitability.js
  };
}

export function newHospital(graph, { id, name, nodeId, specialties, totalBeds, freeBeds }) {
  getNode(graph, nodeId, `Hospital ${name}`);
  return { id, name, nodeId, specialties, totalBeds, freeBeds, bedsFreeAt: [] };
}

const changed = (world) => ({ world, events: [{ type: 'FLEET_CHANGED' }] });

export function requireIdleAmbulance(world, id) {
  const ambulance = world.ambulances.find((item) => item.id === id);
  if (ambulance && ambulance.status !== 'AVAILABLE') {
    throw new RuleError(`${ambulance.code} is on a trip. Try again when it is available.`);
  }
}

export function addAmbulance(graph, world, ambulance) {
  return changed({ ...world, ambulances: [...world.ambulances, newAmbulance(graph, ambulance)] });
}

export function moveAmbulance(graph, world, id, nodeId) {
  requireIdleAmbulance(world, id);
  return changed({
    ...world,
    ambulances: world.ambulances.map((item) => (item.id === id ? newAmbulance(graph, { ...item, nodeId }) : item)),
  });
}

/** A fact about the vehicle, so it can also change during a trip. @param {'BASIC' | 'ADVANCED' | null} level */
export const setLevel = (world, id, level) => changed({ ...world, ambulances: world.ambulances.map((item) => (item.id === id ? { ...item, level } : item)) });

export function removeAmbulance(world, id) {
  requireIdleAmbulance(world, id);
  return changed({ ...world, ambulances: world.ambulances.filter((item) => item.id !== id) });
}

export function addHospital(graph, world, hospital) {
  return changed({ ...world, hospitals: [...world.hospitals, newHospital(graph, hospital)] });
}

/** changes: { specialties?, totalBeds?, freeBeds? } */
export function updateHospital(world, id, changes) {
  return changed({
    ...world,
    hospitals: world.hospitals.map((item) => {
      if (item.id !== id) return item;
      const next = { ...item, ...changes };
      if (world.realTime && changes.freeBeds !== undefined) Object.assign(next, { bedsAt: world.simTime, freeIcuBeds: null }); // nobody has confirmed the ICU beds now
      if (next.freeBeds > next.totalBeds) throw new RuleError('Free beds cannot be more than total beds');
      return next;
    }),
  });
}

export function removeHospital(world, id) {
  if (world.emergencies.some((emergency) => emergency.hospitalId === id)) {
    throw new RuleError('A patient is on the way to this hospital. Try again after the trip.');
  }
  return changed({ ...world, hospitals: world.hospitals.filter((item) => item.id !== id) });
}
