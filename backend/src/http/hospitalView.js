// What a hospital may see: its own ambulances, and patients on the way to it.
// Like ws/visibility.js, this lists what IS allowed, so nothing new leaks by accident.

import { bedView } from '../core/beds.js';
import { CRITICAL } from '../core/condition.js';
import { compareUrgency } from '../core/dispatch.js';
import { canDispatch, isLost } from '../core/duty.js';
import { ON_SCENE_SECONDS } from '../core/engine.js';
import { secondsRemaining } from '../core/movement.js';
import { secondsTo } from '../core/routing/search.js';
import { travelTimesNow } from '../core/traffic/travelTimes.js';

/** Seconds until the patient arrives, without red lights. Null when nobody knows where the ambulance is, or our map has no route for it. */
function arrivalSeconds(graph, world, { status, nodeId, times }, ambulance, fromPatient, cost) {
  if (isLost(ambulance)) return null;
  if (!ambulance.route && status !== 'ON_SCENE') return null; // outside our map
  const driving = ambulance.route ? secondsRemaining(graph, ambulance.route, cost) : 0;
  if (status === 'TO_HOSPITAL') return driving;
  const onScene = status === 'ON_SCENE' ? Math.max(0, times.atPatient + ON_SCENE_SECONDS - world.simTime) : ON_SCENE_SECONDS;
  return driving + onScene + (fromPatient.get(nodeId) ?? 0);
}

/** Null when the hospital is closed. */
export function hospitalOverview(graph, world, hospitalId) {
  const hospital = world.hospitals.find(({ id }) => id === hospitalId);
  if (!hospital) return null;
  const cost = travelTimesNow(graph, world);
  const patients = world.emergencies.filter((emergency) => emergency.hospitalId === hospitalId).sort(compareUrgency);
  const fromPatient = patients.length > 0 ? secondsTo(graph, hospital.nodeId, cost) : null;
  return {
    name: hospital.name,
    ...bedView(world, hospital),
    totalBeds: hospital.totalBeds,
    ambulances: ownAmbulances(world, hospitalId).map((ambulance) => ({
      id: ambulance.id, code: ambulance.code, status: ambulance.status, duty: ambulance.duty,
      location: isLost(ambulance) ? 'LOST' : ambulance.mode, free: canDispatch(ambulance),
    })),
    ...(world.shadow && { shadow: true }),
    // In shadow mode the hospital hears of patients in its usual way, and must not rely on us.
    incoming: (world.shadow ? [] : patients).map((emergency) => {
      const ambulance = world.ambulances.find(({ id }) => id === emergency.ambulanceId);
      const seconds = arrivalSeconds(graph, world, emergency, ambulance, fromPatient, cost);
      return {
        id: emergency.id, type: emergency.type, severity: emergency.severity, status: emergency.status,
        ...(world.realTime && { accepted: emergency.hospitalAnswer?.accepted ?? null }), // null: no answer yet
        confirmed: emergency.severityLog.length > 0,
        arrivalSeconds: seconds === null ? null : Math.ceil(seconds),
        ambulance: ambulance.hospitalId === hospitalId ? ambulance.code : null, // null: not one of its own
      };
    }),
  };
}

/**
 * For the map of the hospital: only the ambulances on the way to it, and its own ones. The patient is where the road ends,
 * and the exact place stays with the crew.
 * @param {object} live.snapshot  the payload of the newest snapshot
 * @param {(ambulanceId: string) => object | null} live.getTrip  see core/tripView.js
 */
export function hospitalMap(graph, world, hospitalId, { snapshot, getTrip }) {
  const hospital = world.hospitals.find(({ id }) => id === hospitalId);
  if (!hospital || !snapshot) return null;
  const node = graph.nodes.get(hospital.nodeId);
  const isComing = new Map(world.emergencies.filter((call) => call.hospitalId === hospitalId && call.ambulanceId).map((call) => [call.ambulanceId, call]));
  const isOwn = new Set(ownAmbulances(world, hospitalId).map(({ id }) => id));
  const ambulances = snapshot.ambulances.filter(({ id, emergencyId }) => isComing.has(id) || (isOwn.has(id) && !emergencyId));
  return {
    hospital: { id: hospital.id, name: hospital.name, position: hospital.position ?? [node.lat, node.lon], freeBeds: hospital.freeBeds, totalBeds: hospital.totalBeds, specialties: hospital.specialties },
    ambulances,
    signals: snapshot.signals,
    emergencies: [...isComing.values()].map(({ id, type, severity, status, position, ambulanceId, hospitalName }) => ({ id, type, severity, status, position, ambulanceId, hospitalId, hospitalName })),
    trips: [...isComing.keys()].map(getTrip).filter(Boolean),
  };
}

export const ownAmbulances = (world, hospitalId) => world.ambulances.filter((ambulance) => ambulance.hospitalId === hospitalId);

/**
 * For each driver: how many patients they assessed since then, and for how many of them they chose critical at
 * least once. Confirming a reported "critical" counts too. A patient counts once for each driver.
 * @returns {Map<string, { assessed: number, critical: number }>}  by username
 */
export function countAssessments(emergencies, usernames, since) {
  const counts = new Map(usernames.map((name) => [name, { assessed: 0, critical: 0 }]));
  const from = since.toISOString();
  for (const { severityLog } of emergencies) {
    const recent = severityLog.filter(({ at }) => at >= from);
    for (const name of new Set(recent.map(({ by }) => by))) {
      const count = counts.get(name);
      if (!count) continue;
      count.assessed += 1;
      if (recent.some(({ by, to }) => by === name && to === CRITICAL)) count.critical += 1;
    }
  }
  return counts;
}

/** Patients who have arrived. Null: the ambulance is not one of its own. */
export function arrivedView(emergencies, ambulances) {
  const codes = new Map(ambulances.map(({ id, code }) => [id, code]));
  return emergencies.map(({ id, type, severity, ambulanceId, times, createdAt }) => ({
    id, type, severity, calledAt: createdAt, ambulance: codes.get(ambulanceId) ?? null, tripSeconds: times.atHospital - times.created,
  }));
}

const LOG_LINES = 20;

/** Newest first. Who drives for another hospital is not shown. */
export function severityLogView(emergencies, ambulances) {
  const codes = new Map(ambulances.map(({ id, code }) => [id, code]));
  return emergencies
    .flatMap(({ id, type, ambulanceId, severityLog }) => severityLog.map(({ from, to, reason, by, at }, i) => {
      const ambulance = codes.get(ambulanceId) ?? null;
      return { id: `${id}-${i}`, type, from, to, reason, at, ambulance, by: ambulance && by };
    }))
    .sort((a, b) => (a.at < b.at ? 1 : -1))
    .slice(0, LOG_LINES);
}
