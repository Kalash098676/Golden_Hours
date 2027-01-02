// What a dispatcher can decide about a call: which ambulance goes, and that
// nobody has to go any more. The engine sends the closest ambulance by itself,
// so these are corrections. Nothing changes for a patient who is being helped.

import { chooseAmbulance } from './dispatch.js';
import { canDispatch, isLost } from './duty.js';
import { giveBack, useBed } from './beds.js';
import { startLeg, startRoute } from './engine.js';
import { RuleError } from './errors.js';
import { equipmentDoubt } from './suitability.js';
import { departure } from './movement.js';
import { newOffer } from './offers.js';
import { mayBring, mayServe } from './ownership.js';
import { secondsTo } from './routing/search.js';
import { travelTimesNow } from './traffic/travelTimes.js';

/** Why a dispatcher cancelled a call. */
export const CANCEL_REASONS = ['duplicate', 'false_alarm', 'not_needed'];

const OPEN = ['WAITING', 'TO_PATIENT']; // nobody has reached the patient yet

function requireOpen(world, id) {
  const emergency = world.emergencies.find((item) => item.id === id);
  if (!emergency) throw new RuleError('This emergency is already closed');
  if (!OPEN.includes(emergency.status)) throw new RuleError('An ambulance has already reached this patient');
  return emergency;
}

/**
 * The ambulances that could take this call, fastest first, with the one that
 * has it now. `seconds` is the drive without red lights, null when unknown.
 */
export function assignmentOptions(graph, world, id) {
  const emergency = requireOpen(world, id);
  const cost = travelTimesNow(graph, world);
  const toPatient = secondsTo(graph, emergency.nodeId, cost);
  const isCurrent = (ambulance) => ambulance.id === emergency.ambulanceId;
  const recommended = chooseAmbulance(
    graph,
    // For this comparison the ambulance that has the call counts as free.
    world.ambulances.filter((ambulance) => isCurrent(ambulance) || mayServe(world, ambulance, emergency)).map((ambulance) => (isCurrent(ambulance) ? { ...ambulance, status: 'AVAILABLE' } : ambulance)),
    emergency.nodeId,
    cost,
  );
  return world.ambulances
    .filter((ambulance) => isCurrent(ambulance) || canDispatch(ambulance))
    .map((ambulance) => {
      const start = departure(graph, ambulance, cost);
      const seconds = isLost(ambulance) ? Infinity : start.seconds + (toPatient.get(start.nodeId, start.arrivedBy) ?? Infinity);
      return {
        ambulanceId: ambulance.id,
        code: ambulance.code,
        seconds: Number.isFinite(seconds) ? Math.ceil(seconds) : null,
        current: isCurrent(ambulance),
        recommended: ambulance.id === recommended?.id,
        ...(world.realTime && { level: ambulance.level ?? null, doubt: equipmentDoubt(emergency.severity, ambulance.level) }),
        ...(!mayServe(world, ambulance, emergency) && { otherHospital: true }), // only a person may send it
      };
    })
    .sort((a, b) => (a.seconds ?? Infinity) - (b.seconds ?? Infinity) || (a.code < b.code ? -1 : 1));
}

/** Takes the call away from an ambulance. It is free at once, but first finishes the road it is on. */
function release(graph, old, cost) {
  const ambulance = { ...old, status: 'AVAILABLE', emergencyId: null, atRed: false };
  if (!old.route || old.mode === 'GPS') return { ...ambulance, route: null, goalId: null };
  startRoute(graph, ambulance, departure(graph, old, cost).nodeId, cost);
  return ambulance;
}

/**
 * Gives a call to another ambulance.
 * @param {string|null} change.from  the ambulance the dispatcher saw on the call. If
 *   someone else changed it in the meantime, this is refused.
 */
export function reassign(graph, world, { emergencyId, from, to, by }) {
  const old = requireOpen(world, emergencyId);
  if (old.ambulanceId !== from) throw new RuleError('Someone has just changed this call. Look at it again.');
  if (to === from) throw new RuleError('This ambulance already has the call');
  const chosen = world.ambulances.find((item) => item.id === to);
  if (!chosen || !canDispatch(chosen)) throw new RuleError('This ambulance is not free any more');

  const cost = travelTimesNow(graph, world);
  const ambulance = { ...chosen, emergencyId };
  const emergency = {
    ...old,
    ambulanceId: to,
    times: { ...old.times, assigned: old.times.assigned ?? world.simTime },
    ...(old.problems && { problems: [] }), // a person has decided now
    ...(world.mustAccept && { offer: newOffer(world, chosen, by) }),
    reassigned: [...(old.reassigned ?? []), { from, to, by, simTime: world.simTime }],
  };
  delete emergency.noOwnAmbulance;
  delete emergency.askPerson;
  delete emergency.noRoute;
  // The program chose this hospital for the other ambulance. This one may bring patients only to its own.
  const reserved = world.hospitals.find(({ id }) => id === old.hospitalId);
  const isWrong = reserved && !old.hospitalChanges && !mayBring(world, ambulance, reserved.id);
  if (isWrong) Object.assign(emergency, { hospitalId: null, hospitalName: null, ...(old.hospitalAnswer && { hospitalAnswer: null }) });
  const hospital = isWrong && giveBack(reserved, old);
  startLeg(graph, ambulance, emergency, 'TO_PATIENT', emergency.nodeId, cost);
  const previous = world.ambulances.find((item) => item.id === from);
  const released = previous && release(graph, previous, cost);
  return {
    world: {
      ...world,
      ambulances: world.ambulances.map((item) => (item === chosen ? ambulance : item === previous ? released : item)),
      hospitals: isWrong ? world.hospitals.map((item) => (item === reserved ? hospital : item)) : world.hospitals,
      emergencies: world.emergencies.map((item) => (item === old ? emergency : item)),
    },
    events: [
      { type: 'EMERGENCY_UPDATED', emergency },
      { type: 'ROUTE_UPDATED', ambulance },
      ...(isWrong ? [{ type: 'HOSPITAL_UPDATED', hospital }] : []),
      ...(released ? [{ type: 'ROUTE_UPDATED', ambulance: released }] : []),
    ],
  };
}

/** Closes a call that nobody has reached yet, and frees its ambulance and bed. */
export function cancelEmergency(graph, world, { emergencyId, reason, by }) {
  const old = requireOpen(world, emergencyId);
  const emergency = { ...old, status: 'CANCELLED', cancelled: { reason, by, simTime: world.simTime } };
  const previous = world.ambulances.find((item) => item.id === old.ambulanceId);
  const released = previous && release(graph, previous, travelTimesNow(graph, world));
  const reserved = world.hospitals.find((item) => item.id === old.hospitalId);
  const hospital = reserved && giveBack(reserved, old);
  return {
    world: {
      ...world,
      ambulances: world.ambulances.map((item) => (item === previous ? released : item)),
      hospitals: world.hospitals.map((item) => (item === reserved ? hospital : item)),
      emergencies: world.emergencies.filter((item) => item !== old),
    },
    events: [
      { type: 'EMERGENCY_UPDATED', emergency },
      ...(released ? [{ type: 'ROUTE_UPDATED', ambulance: released }] : []),
      ...(hospital ? [{ type: 'HOSPITAL_UPDATED', hospital }] : []),
    ],
  };
}

/** How a trip ended that the system could not follow to its end. */
export const CLOSE_OUTCOMES = ['arrived', 'other_vehicle', 'not_needed'];

/** Why a trip that seems to go on normally was closed. A fixed list, so nobody writes patient details into it. */
export const CLOSE_REASONS = ['phone_left', 'steps_not_pressed', 'plan_changed', 'mistake'];

/**
 * A dispatcher ends a trip by hand after the patient was reached: the phone is silent, or no hospital was found. With
 * real ambulances every trip can be closed, because a phone that was left behind looks like a normal trip. That needs a
 * reason. In the simulation such a trip always ends by itself. It counts as interrupted and never as completed, because nobody measured it.
 */
export function closeTrip(world, { emergencyId, outcome, reason, by }) {
  const old = world.emergencies.find((item) => item.id === emergencyId);
  if (!old) throw new RuleError('This emergency is already closed');
  if (OPEN.includes(old.status)) throw new RuleError('Nobody has reached this patient yet. Cancel the call or send another ambulance.');
  const previous = world.ambulances.find((item) => item.id === old.ambulanceId);
  const seemsNormal = !isLost(previous) && old.hospitalId;
  if (seemsNormal && !world.realTime) throw new RuleError('This trip is going on normally');
  if (seemsNormal && !reason) throw new RuleError('This trip seems to go on normally. Choose a reason to close it.');
  const emergency = { ...old, status: 'INTERRUPTED', closed: { outcome, ...(reason && { reason }), by, simTime: world.simTime } };
  const released = {
    ...previous, status: 'AVAILABLE', emergencyId: null, route: null, goalId: null, atRed: false, told: null,
    ...(previous.duty === 'NEW' && { mode: null }),
  };
  const reserved = world.hospitals.find((item) => item.id === old.hospitalId);
  const hospital = reserved && (outcome === 'arrived' ? useBed(world, reserved) : giveBack(reserved, old));
  return {
    world: {
      ...world,
      ambulances: world.ambulances.map((item) => (item === previous ? released : item)),
      hospitals: world.hospitals.map((item) => (item === reserved ? hospital : item)),
      emergencies: world.emergencies.filter((item) => item !== old),
    },
    events: [
      { type: 'EMERGENCY_UPDATED', emergency },
      { type: 'ROUTE_UPDATED', ambulance: released },
      ...(hospital ? [{ type: 'HOSPITAL_UPDATED', hospital }] : []),
    ],
  };
}
