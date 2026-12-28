// The simulation engine. It has no timer, database or network code: it is
// given a world and returns the next one. Same inputs, same outputs.
//
// Ambulance:  AVAILABLE -> TO_PATIENT -> ON_SCENE -> TO_HOSPITAL -> AVAILABLE
// Emergency:  WAITING -> TO_PATIENT -> ON_SCENE -> TO_HOSPITAL -> COMPLETED

import { chooseAmbulance, chooseHospital, compareUrgency } from './dispatch.js';
import { advanceAlongRoute, locateOnEdge } from './movement.js';
import { astar } from './routing/search.js';

export const TICK_SECONDS = 0.1;
export const ON_SCENE_SECONDS = 180; // assumed time to treat and load the patient
export const BED_STAY_SECONDS = 1800; // assumed; short, so that beds free up in a demo

/**
 * @param {object[]} setup.ambulances  { id, code, nodeId }
 * @param {object[]} setup.hospitals   { id, name, nodeId, specialties, totalBeds, freeBeds }
 */
export function createWorld(graph, { ambulances, hospitals = [] }) {
  return {
    tick: 0,
    simTime: 0,
    ambulances: ambulances.map(({ id, code, nodeId }) => {
      const node = getNode(graph, nodeId, `Ambulance ${code}`);
      return {
        id, code, status: 'AVAILABLE', emergencyId: null, nodeId, route: null,
        position: [node.lat, node.lon], heading: 0, speedKmh: 0,
      };
    }),
    hospitals: hospitals.map(({ id, name, nodeId, specialties, totalBeds, freeBeds }) => {
      getNode(graph, nodeId, `Hospital ${name}`);
      return { id, name, nodeId, specialties, totalBeds, freeBeds, bedsFreeAt: [] };
    }),
    emergencies: [], // unfinished ones only; finished ones live in the database
  };
}

function getNode(graph, nodeId, owner) {
  const node = graph.nodes.get(nodeId);
  if (!node) throw new Error(`${owner} is at unknown node ${nodeId}`);
  return node;
}

/**
 * Adds an emergency between ticks. It works while paused too, because it does
 * not move time forward. The next tick sends an ambulance.
 */
export function createEmergency(graph, world, { id, type, severity, nodeId }) {
  const node = getNode(graph, nodeId, `Emergency ${id}`);
  const emergency = {
    id, type, severity, nodeId,
    position: [node.lat, node.lon],
    status: 'WAITING',
    ambulanceId: null,
    hospitalId: null,
    times: { created: world.simTime, assigned: null, atPatient: null, leftScene: null, atHospital: null },
    routes: [],
  };
  return {
    world: { ...world, emergencies: [...world.emergencies, emergency] },
    emergency,
    events: [{ type: 'EMERGENCY_UPDATED', emergency }],
  };
}

/** Advances the world by one tick and reports what happened. */
export function tick(graph, world) {
  // We change a copy, so the caller's world stays exactly as it was.
  const next = {
    tick: world.tick + 1,
    // Multiplying avoids the tiny errors of adding 0.1 thousands of times.
    simTime: (world.tick + 1) * TICK_SECONDS,
    ambulances: world.ambulances.map((ambulance) => ({ ...ambulance })),
    hospitals: world.hospitals.map((hospital) => ({ ...hospital })),
    emergencies: world.emergencies.map((emergency) => ({ ...emergency })),
  };
  const changed = { emergencies: new Set(), ambulances: new Set(), hospitals: new Set() };

  releaseBeds(next, changed);
  for (const ambulance of next.ambulances) updateAmbulance(graph, next, ambulance, changed);
  sendAmbulances(graph, next, changed);
  reserveHospitals(graph, next, changed);

  next.emergencies = next.emergencies.filter((emergency) => emergency.status !== 'COMPLETED');
  return {
    world: next,
    events: [
      ...[...changed.emergencies].map((emergency) => ({ type: 'EMERGENCY_UPDATED', emergency })),
      ...[...changed.ambulances].map((ambulance) => ({ type: 'ROUTE_UPDATED', ambulance })),
      ...[...changed.hospitals].map((hospital) => ({ type: 'HOSPITAL_UPDATED', hospital })),
    ],
  };
}

function releaseBeds(world, changed) {
  for (const hospital of world.hospitals) {
    const stillUsed = hospital.bedsFreeAt.filter((time) => time > world.simTime);
    const released = hospital.bedsFreeAt.length - stillUsed.length;
    if (released === 0) continue;
    hospital.bedsFreeAt = stillUsed;
    hospital.freeBeds += released;
    changed.hospitals.add(hospital);
  }
}

function updateAmbulance(graph, world, ambulance, changed) {
  if (ambulance.status === 'AVAILABLE') return;
  const emergency = world.emergencies.find(({ id }) => id === ambulance.emergencyId);

  if (ambulance.status === 'ON_SCENE') {
    const ready = world.simTime >= emergency.times.atPatient + ON_SCENE_SECONDS;
    if (!ready || !emergency.hospitalId) return; // stay with the patient until a bed is found
    const hospital = world.hospitals.find(({ id }) => id === emergency.hospitalId);
    startLeg(graph, ambulance, emergency, 'TO_HOSPITAL', hospital.nodeId);
    recordTime(emergency, 'leftScene', world.simTime);
    changed.emergencies.add(emergency);
    changed.ambulances.add(ambulance);
    return;
  }

  if (!drive(graph, ambulance)) return;

  // Arrived: at the patient or at the hospital.
  const { edgeIds } = ambulance.route;
  if (edgeIds.length > 0) ambulance.nodeId = graph.edges.get(edgeIds.at(-1)).to;
  ambulance.route = null;
  ambulance.speedKmh = 0;
  if (ambulance.status === 'TO_PATIENT') {
    ambulance.status = 'ON_SCENE';
    emergency.status = 'ON_SCENE';
    recordTime(emergency, 'atPatient', world.simTime);
  } else {
    ambulance.status = 'AVAILABLE';
    ambulance.emergencyId = null;
    emergency.status = 'COMPLETED';
    recordTime(emergency, 'atHospital', world.simTime);
    const hospital = world.hospitals.find(({ id }) => id === emergency.hospitalId);
    hospital.bedsFreeAt = [...hospital.bedsFreeAt, world.simTime + BED_STAY_SECONDS];
  }
  changed.emergencies.add(emergency);
  changed.ambulances.add(ambulance);
}

/** Moves the ambulance for one tick. Returns true when it reaches the end. */
function drive(graph, ambulance) {
  if (ambulance.route.edgeIds.length === 0) return true; // already there
  const { route, arrived } = advanceAlongRoute(graph, ambulance.route, TICK_SECONDS);
  const edge = graph.edges.get(route.edgeIds[route.edgeIndex]);
  Object.assign(ambulance, { route, speedKmh: edge.speedKmh }, locateOnEdge(edge, route.offset));
  return arrived;
}

/** Gives waiting emergencies an ambulance, most urgent first. */
function sendAmbulances(graph, world, changed) {
  const waiting = world.emergencies.filter(({ status }) => status === 'WAITING').sort(compareUrgency);
  for (const emergency of waiting) {
    const ambulance = chooseAmbulance(graph, world.ambulances, emergency.nodeId);
    if (!ambulance) return; // all busy: the rest stay in the queue
    ambulance.emergencyId = emergency.id;
    emergency.ambulanceId = ambulance.id;
    recordTime(emergency, 'assigned', world.simTime);
    startLeg(graph, ambulance, emergency, 'TO_PATIENT', emergency.nodeId);
    changed.emergencies.add(emergency);
    changed.ambulances.add(ambulance);
  }
}

/** Reserves a bed for every patient who has an ambulance but no hospital yet. */
function reserveHospitals(graph, world, changed) {
  const needed = world.emergencies.filter((e) => e.ambulanceId && !e.hospitalId).sort(compareUrgency);
  for (const emergency of needed) {
    const hospital = chooseHospital(graph, world.hospitals, emergency.nodeId, emergency.type);
    if (!hospital) continue; // none has a bed now, so try again next tick
    hospital.freeBeds -= 1;
    emergency.hospitalId = hospital.id;
    changed.emergencies.add(emergency);
    changed.hospitals.add(hospital);
  }
}

function startLeg(graph, ambulance, emergency, status, goalId) {
  const path = astar(graph, ambulance.nodeId, goalId);
  if (!path) throw new Error(`No route from ${ambulance.nodeId} to ${goalId}`);
  ambulance.status = status;
  ambulance.route = { edgeIds: path.edgeIds, edgeIndex: 0, offset: 0 };
  emergency.status = status;
  emergency.routes = [...emergency.routes, { leg: status, ...path }];
}

function recordTime(emergency, name, simTime) {
  emergency.times = { ...emergency.times, [name]: simTime };
}
