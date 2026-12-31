// Brings the live city back after a restart. The calls themselves are saved one
// by one, and the rest (where ambulances are, beds, time) in one snapshot. The
// two are written at different moments, so they can disagree a little.

import { asReal } from './duty.js';
import { giveBack, holdBed, useBed } from './beds.js';
import { atRealTime, startRoute } from './engine.js';
import { isUnanswered } from './offers.js';
import { TICKS_PER_SECOND } from './time.js';
import { travelTimesNow } from './traffic/travelTimes.js';

const PROGRESS = ['WAITING', 'TO_PATIENT', 'ON_SCENE', 'TO_HOSPITAL']; // everything else is closed

/** What is saved. The place of a real phone is personal, so it is left out, and so is its route. */
export function takeSnapshot({ tick, simTime, realTime = false, clock, corridor, congestion, ambulances, hospitals, emergencies }) {
  return {
    tick, simTime, realTime, clock, corridor, congestion,
    ambulances: ambulances.map(({ id, status, emergencyId, mode, nodeId, position, route }) => (
      mode === 'GPS' ? { id, status, emergencyId } : { id, status, emergencyId, nodeId, position, route }
    )),
    hospitals: hospitals.map(({ id, freeBeds, bedsFreeAt, bedsAt, freeIcuBeds }) => ({ id, freeBeds, bedsFreeAt, ...(bedsAt !== undefined && { bedsAt }), ...(freeIcuBeds != null && { freeIcuBeds }) })),
    emergencies,
  };
}

/** The newer one of the two saved versions of a call. Null if it was closed. */
function newestOf(inSnapshot, stored) {
  if (!stored) return inSnapshot;
  if (!PROGRESS.includes(stored.status)) return null;
  if (!inSnapshot) return stored;
  if ((stored.placeChanges?.length ?? 0) > (inSnapshot.placeChanges?.length ?? 0)) return stored; // never back to a wrong place
  const ahead = PROGRESS.indexOf(stored.status) - PROGRESS.indexOf(inSnapshot.status);
  return ahead > 0 || (ahead === 0 && stored.ambulanceId !== inSnapshot.ambulanceId) ? stored : inSnapshot;
}

/**
 * @param {object} world     a new world with the fleet and hospitals of the database. With real ambulances it is at
 *   the time of now, so the time without a server counts for every open call.
 * @param {object} snapshot  from takeSnapshot()
 * @param {object[]} stored  the saved calls that are open or that the snapshot names
 * @returns {{ world: object, lostIds: string[] }}  lostIds: open calls that could not go on
 */
export function restoreWorld(graph, world, snapshot, stored) {
  if (world.realTime && !snapshot.realTime) return restoreWorld(graph, world, ...toRealTime(world.simTime, snapshot, stored));
  const storedById = new Map(stored.map((call) => [call.id, call]));
  const savedCalls = new Map(snapshot.emergencies.map((call) => [call.id, call]));
  const savedAmbulances = new Map(snapshot.ambulances.map((ambulance) => [ambulance.id, ambulance]));
  const savedHospitals = new Map(snapshot.hospitals.map((hospital) => [hospital.id, hospital]));
  const ids = [...new Set([...savedCalls.keys(), ...storedById.keys()])];
  const found = ids.map((id) => newestOf(savedCalls.get(id), storedById.get(id))).filter(Boolean).map((call) => ({ ...call }));
  // One damaged record must not take the others with it. It is reported as lost.
  const calls = found.filter(({ times }) => typeof times?.created === 'number');
  const lostIds = found.filter((call) => !calls.includes(call)).map(({ id }) => id);

  // A call can be newer than the snapshot. Time must never run backwards for it.
  const latest = Math.max(snapshot.simTime, ...calls.flatMap(({ times }) => Object.values(times).filter((time) => time !== null)));
  const tick = world.realTime ? snapshot.tick : Math.max(snapshot.tick, Math.ceil(latest * TICKS_PER_SECOND));
  const time = world.realTime
    ? atRealTime(world, Math.max(latest, world.simTime)).world
    : { simTime: tick / TICKS_PER_SECOND, clock: snapshot.clock };
  const next = {
    // A state of real ambulances always has the corridor off. That says nothing about the simulation.
    ...world, corridor: snapshot.realTime ? world.corridor : snapshot.corridor, ...time, tick,
    congestion: snapshot.congestion.map((area) => ({ ...area, edgeIds: area.edgeIds.filter((id) => graph.edges.has(id)) })),
    hospitals: world.hospitals.map((hospital) => {
      const saved = savedHospitals.get(hospital.id);
      if (!saved) return { ...hospital };
      const freeBeds = Math.min(hospital.totalBeds, saved.freeBeds);
      return { ...hospital, freeBeds, bedsFreeAt: saved.bedsFreeAt, ...(world.realTime && saved.bedsAt !== undefined && { bedsAt: saved.bedsAt }), ...(world.realTime && saved.freeIcuBeds != null && { freeIcuBeds: saved.freeIcuBeds }) };
    }),
    ambulances: world.ambulances.map((ambulance) => placeOf(graph, ambulance, savedAmbulances.get(ambulance.id))),
    emergencies: [],
  };
  const cost = travelTimesNow(graph, next);

  for (const [id, saved] of savedCalls) keepBed(next, saved, calls.find((call) => call.id === id), storedById.get(id));
  for (const call of calls) {
    if (!savedCalls.get(call.id)?.hospitalId && call.hospitalId) {
      const hospital = next.hospitals.find((item) => item.id === call.hospitalId);
      if (hospital && world.realTime) holdBed(next, hospital, call);
      else if (hospital) hospital.freeBeds = Math.max(0, hospital.freeBeds - 1);
    }
    if (canGoOn(graph, next, call, savedAmbulances.get(call.ambulanceId), cost)) next.emergencies.push(call);
    else {
      lostIds.push(call.id);
      const hospital = next.hospitals.find((item) => item.id === call.hospitalId);
      if (hospital) Object.assign(hospital, giveBack(hospital, call));
    }
  }
  return { world: next, lostIds };
}

/**
 * A state from before real ambulances had real time. How long the server was down is unknown, so its last moment
 * counts as now. The times stay useful for the order of the calls, but nothing is measured with them.
 */
function toRealTime(now, snapshot, stored) {
  const all = [...snapshot.emergencies, ...stored].flatMap(({ times }) => Object.values(times ?? {}));
  const ahead = now - Math.max(snapshot.simTime, ...all.filter((time) => time !== null));
  const moveCall = (call) => ({
    ...call, realTime: true, timesEstimated: true,
    times: call.times && Object.fromEntries(Object.entries(call.times).map(([step, time]) => [step, time === null ? null : time + ahead])),
  });
  return [{
    ...snapshot, realTime: true, simTime: snapshot.simTime + ahead,
    congestion: snapshot.congestion.map((area) => ({ ...area, startsAt: area.startsAt + ahead, endsAt: area.endsAt + ahead })),
    hospitals: snapshot.hospitals.map((hospital) => ({ ...hospital, bedsFreeAt: hospital.bedsFreeAt.map((time) => time + ahead) })),
    emergencies: snapshot.emergencies.map(moveCall),
  }, stored.map(moveCall)];
}

const isRoute = (graph, route) => route?.edgeIds.length > 0 && route.edgeIds.every((id) => graph.edges.has(id));

/** Where the simulator left it. A real phone has to say it again, and until then the ambulance has no location. */
function placeOf(graph, ambulance, saved) {
  if (ambulance.mode === 'GPS' || !saved?.position || !graph.nodes.has(saved.nodeId)) return { ...ambulance };
  const route = !saved.emergencyId && isRoute(graph, saved.route) ? saved.route : null;
  return { ...ambulance, nodeId: saved.nodeId, position: saved.position, route };
}

/** The bed of a call that was closed after the snapshot. */
function keepBed(world, saved, open, stored) {
  if (open || !saved.hospitalId) return;
  const hospital = world.hospitals.find(({ id }) => id === saved.hospitalId);
  if (!hospital) return;
  Object.assign(hospital, stored.status === 'COMPLETED' ? useBed(world, hospital) : giveBack(hospital, saved));
}

function canGoOn(graph, world, call, ...rest) {
  const before = world.ambulances.map((ambulance) => ({ ...ambulance }));
  try {
    return goOn(graph, world, call, ...rest);
  } catch {
    world.ambulances = before; // nobody drives for a call that is reported as lost
    return false;
  }
}

/** Puts a call and its ambulance back together. False if that is not possible. */
function goOn(graph, world, call, saved, cost) {
  if (!graph.nodes.has(call.nodeId)) return false;
  if (isUnanswered(call)) call.offer = { ...call.offer, at: world.simTime }; // nobody could answer without a server
  if (call.status === 'WAITING') return true;
  const ambulance = world.ambulances.find(({ id }) => id === call.ambulanceId);
  const hospital = world.hospitals.find(({ id }) => id === call.hospitalId);
  if (!ambulance || ambulance.emergencyId) {
    if (call.status !== 'TO_PATIENT') return false;
    Object.assign(call, { status: 'WAITING', ambulanceId: null, times: { ...call.times, assigned: null } }); // someone else can go
    return true;
  }
  if (call.status === 'TO_HOSPITAL' && !hospital) return false;
  Object.assign(ambulance, { status: call.status, emergencyId: call.id, route: null });
  const same = saved?.emergencyId === call.id && saved.status === call.status;
  if (same && ambulance.mode !== 'GPS' && isRoute(graph, saved.route)) {
    ambulance.route = saved.route;
    return true;
  }
  if (ambulance.mode !== 'GPS' && !same && call.status !== 'TO_PATIENT') {
    const { lat, lon } = graph.nodes.get(call.nodeId);
    Object.assign(ambulance, { nodeId: call.nodeId, position: [lat, lon] });
  }
  if (call.status !== 'ON_SCENE') startRoute(graph, ambulance, call.status === 'TO_PATIENT' ? call.nodeId : hospital.nodeId, cost);
  return true;
}

/**
 * Calls that the server before this one was still saving when it was replaced. Nobody drives to them, so they start
 * again. @returns {{ world, events }}
 */
export function adoptCalls(world, calls) {
  const known = new Set(world.emergencies.map(({ id }) => id));
  const added = calls.filter(({ id, status }) => !known.has(id) && ['WAITING', 'TO_PATIENT'].includes(status)).map((call) => ({
    ...call, status: 'WAITING', ambulanceId: null, hospitalId: null, hospitalName: null, times: { ...call.times, assigned: null }, ...(call.offer && { offer: null }),
  }));
  return { world: { ...world, emergencies: [...world.emergencies, ...added] }, events: added.map((emergency) => ({ type: 'EMERGENCY_UPDATED', emergency })) };
}

/** The ambulances of the database for a new world. With realOnly, the simulator drives none of them. */
export const startingFleet = (fleet, realOnly) => fleet.map(({ id, code, homeNodeId, hospitalId, duty, mode, radio, level = null }) => (
  { id, code, nodeId: homeNodeId, hospitalId, ...(realOnly ? asReal({ duty, mode }) : { duty, mode }), ...(radio && { radio }), ...(realOnly && { level }) }
));
