// Who may be sent to a patient, and who moves the ambulance.
//
// duty:  SIMULATED  no driver has taken it over, so the simulator runs it
//        NEW        waits for a driver who confirms it
//        OFF        a driver has it, but is not on duty (or is still setting up)
//        ON         a driver is on duty
// mode:  DEMO       the simulator moves the ambulance on the map
//        GPS        the driver's phone moves it. `fresh` is false when it is silent.
//        null       the driver has not set a location yet

import { RuleError } from './errors.js';
import { isOffMap } from './gps.js';
import { judgeReading } from './gpsQuality.js';
import { findNearestNode, getNode } from './routing/graph.js';

/** The phone moves this ambulance, but has been silent for too long. */
export const isLost = ({ mode, fresh }) => mode === 'GPS' && !fresh;

/** The one rule for who can get a call. */
export const canDispatch = (ambulance) =>
  ambulance.status === 'AVAILABLE' && !['NEW', 'OFF'].includes(ambulance.duty) && ambulance.mode !== null && !isLost(ambulance)
  && !(ambulance.mode === 'GPS' && ambulance.offMap); // nobody knows how long it would need

const isUnconfirmed = (duty) => duty === 'SIMULATED' || duty === 'NEW';

function change(world, id, makeChanges) {
  const old = world.ambulances.find((item) => item.id === id);
  if (!old) throw new RuleError('Your ambulance is out of service');
  const next = { ...old, ...makeChanges(old) };
  return {
    world: { ...world, ambulances: world.ambulances.map((item) => (item === old ? next : item)) },
    events: next.route === old.route ? [] : [{ type: 'ROUTE_UPDATED', ambulance: next }],
  };
}

const requireNoTrip = ({ status }) => {
  if (status !== 'AVAILABLE') throw new RuleError('Finish the current trip first');
};
const requireConfirmed = ({ duty }) => {
  if (isUnconfirmed(duty)) throw new RuleError('Confirm your ambulance first');
};

/** The driver takes the ambulance over. It gets no calls until the driver is on duty. */
export const confirmAmbulance = (world, id) => change(world, id, (old) => {
  if (!isUnconfirmed(old.duty)) return {};
  requireNoTrip(old);
  return { duty: 'OFF', mode: null };
});

/**
 * The simulator moves the ambulance, from the given place or from where it is.
 * Without a place this also works during a trip, so a trip can still be
 * finished when the phone has no location any more.
 */
export const useDemo = (graph, world, id, nodeId = null) => markSimulated(id, world, change(world, id, (old) => {
  requireConfirmed(old);
  if (nodeId !== null) requireNoTrip(old);
  if ((old.route || old.goalId) && nodeId === null) return { mode: 'DEMO', fresh: false };
  const node = getNode(graph, nodeId ?? old.nodeId, old.code);
  return { mode: 'DEMO', fresh: false, nodeId: node.id, position: [node.lat, node.lon], route: null, goalId: null, speedKmh: 0 };
}));

/** From now on the simulator, and no real crew, decides when this trip is done. Its record has to say so. */
function markSimulated(id, before, { world, events }) {
  const [old, ambulance] = [before, world].map(({ ambulances }) => ambulances.find((item) => item.id === id));
  const call = world.emergencies.find((item) => item.id === ambulance.emergencyId);
  if (!call || old.mode !== 'GPS') return { world, events };
  const emergency = { ...call, finishedBySimulator: true };
  return {
    world: { ...world, emergencies: world.emergencies.map((item) => (item === call ? emergency : item)) },
    events: [...events, { type: 'EMERGENCY_UPDATED', emergency }],
  };
}

/**
 * The phone moves the ambulance from now on. Its later positions go to moveByGps() in engine.js.
 * @param {object} [quality]  see gpsQuality.js. A bad first reading starts nothing.
 */
export function startGps(graph, world, id, position, quality = {}) {
  const { ignored, gps } = judgeReading(null, position, quality);
  return { ...change(world, id, (old) => startAt(graph, old, position, ignored ? null : gps)), ignored };
}

function startAt(graph, old, position, gps) {
  requireConfirmed(old);
  requireNoTrip(old);
  if (!gps) return {};
  return {
    gps,
    mode: 'GPS', fresh: true, position, nodeId: findNearestNode(graph, position).node.id,
    route: null, goalId: null, offMap: isOffMap(graph, position), speedKmh: null, atRed: false,
  };
}

/** The phone is silent: no new calls and no help from signals until it is back. A trip goes on. */
export const loseLocation = (world, id) => change(world, id, ({ mode }) => (mode === 'GPS' ? { fresh: false } : {}));

/**
 * Its driver may not drive any more, and the ambulance waits for another one. The simulator finishes a trip only if
 * it was driving already. A real trip stays open without a location, until a dispatcher decides, see assignment.js.
 */
export const releaseAmbulance = (world, id) => change(world, id, ({ status, mode }) => (
  { duty: 'NEW', mode: status === 'AVAILABLE' ? null : mode, fresh: false }
));

/** With real ambulances only, the simulator drives none. So each one waits for its driver, or for a new location. */
export function asReal({ duty = 'SIMULATED', mode }) {
  if (duty === 'SIMULATED') return { duty: 'NEW', mode: null };
  return mode === 'GPS' ? { duty, mode } : { duty: duty === 'ON' ? 'OFF' : duty, mode: null };
}

/** @param {boolean} [radio]  a dispatcher says it, because this crew has no phone with this page */
export const setDuty = (world, id, onDuty, radio = false) => change(world, id, (old) => {
  requireConfirmed(old);
  if (!onDuty) {
    requireNoTrip(old);
    return { duty: 'OFF' };
  }
  if (old.mode === null) throw new RuleError('Set your location first');
  if (isLost(old)) throw new RuleError('Your phone is not sending its location. Share it again first.');
  return { duty: 'ON', ...((radio || old.radio) && { radio }) };
});

/** Its crew has a phone with this page after all. */
export const usePhone = (world, id) => change(world, id, () => ({ radio: false }));
