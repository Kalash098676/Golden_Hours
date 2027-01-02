// Shadow mode: people dispatch as usual, and GoldenHour only writes down what it would have done. Every decision here
// was made by a person somewhere else and is recorded afterwards. Nothing is sent to a crew.

import { cancelEmergency, reassign } from './assignment.js';
import { chooseAmbulance } from './dispatch.js';
import { isLost } from './duty.js';
import { createEmergency, pickHospital } from './engine.js';
import { RuleError } from './errors.js';
import { STEP_READINGS } from './gpsQuality.js';
import { changeHospital } from './hospitalChoice.js';
import { departure } from './movement.js';
import { mayServe } from './ownership.js';
import { secondsFrom, secondsTo } from './routing/search.js';
import { travelTimesNow } from './traffic/travelTimes.js';

/** Why people decided differently. Fixed lists, so nobody writes patient details into them. */
export const DISAGREE_REASONS = {
  ambulance: ['closer_in_reality', 'crew_busy', 'equipment', 'habit', 'wrong_data', 'other'],
  hospital: ['no_bed', 'no_specialist', 'family_wish', 'habit', 'wrong_data', 'other'],
};
/** Why a call was never entered here. */
export const MISSED_REASONS = ['too_busy', 'forgotten', 'system_down', 'no_login', 'other'];
/** The patient was fetched by a vehicle that GoldenHour does not know. */
export const OUTSIDE = 'outside';

const whole = (seconds) => (Number.isFinite(seconds) ? Math.ceil(seconds) : null);

/** What the program would have done at this moment. */
export function suggest(graph, world, emergency) {
  const cost = travelTimesNow(graph, world);
  const allowed = world.ambulances.filter((ambulance) => mayServe(world, ambulance, emergency)
    // The dispatcher of a hospital can only send its own, so another one would not be a fair comparison.
    && (!emergency.forHospital || ambulance.hospitalId === emergency.forHospital));
  const ambulance = chooseAmbulance(graph, allowed, emergency.nodeId, cost);
  const start = ambulance && departure(graph, ambulance, cost);
  const hospital = pickHospital(graph, world, { ...emergency, ambulanceId: ambulance?.id ?? null }, cost);
  return {
    at: world.simTime,
    ambulance: ambulance && { id: ambulance.id, code: ambulance.code, seconds: whole(start.seconds + secondsTo(graph, emergency.nodeId, cost).get(start.nodeId, start.arrivedBy)) },
    hospital: hospital && { id: hospital.id, name: hospital.name, seconds: whole(secondsFrom(graph, emergency.nodeId, cost).get(hospital.nodeId)) },
  };
}

export function createShadowCall(graph, world, details) {
  const result = createEmergency(graph, world, details);
  try {
    result.emergency.suggestion = suggest(graph, world, result.emergency);
  } catch (error) {
    console.error('There is no suggestion for this call:', error); // the record of the call matters more
    result.emergency.suggestion = { at: world.simTime, ambulance: null, hospital: null };
  }
  return result;
}

/** What staff may see: each half of the suggestion only after the real decision, so that it cannot influence it. */
export function hideSuggestion(emergency) {
  if (!emergency.suggestion) return emergency;
  const { suggestion: { ambulance, hospital }, ...rest } = emergency;
  const shown = { ...(rest.decision?.ambulance && { ambulance }), ...(rest.decision?.hospital && { hospital }) };
  return Object.keys(shown).length > 0 ? { ...rest, suggestion: shown } : rest;
}

const findCall = (world, id) => {
  const call = world.emergencies.find((item) => item.id === id);
  if (!call) throw new RuleError('This emergency is already closed');
  return call;
};

/** The same result, with changes to one call and one ambulance in the world and in the news. */
function patch({ world, events }, { emergency, ambulance }) {
  const change = (item, changes) => (changes && item.id === changes.id ? { ...item, ...changes } : item);
  return {
    world: { ...world, emergencies: world.emergencies.map((item) => change(item, emergency)), ambulances: world.ambulances.map((item) => change(item, ambulance)) },
    events: events.map((event) => ({
      ...event, ...(event.emergency && { emergency: change(event.emergency, emergency) }), ...(event.ambulance && { ambulance: change(event.ambulance, ambulance) }),
    })),
  };
}

/** Only the first decision counts, because after it the suggestion is visible. */
function decide({ decision = {}, suggestion }, part, choice, { by, late = false, at }) {
  if (decision[part]) return decision;
  const suggested = suggestion?.[part] ?? null;
  return { ...decision, [part]: { ...choice, same: suggested && suggested.id === choice.id, late, by, at } };
}

/**
 * Records which ambulance a person has sent.
 * @param {string|null} change.from  the one that the page showed
 * @param {string} change.to  an ambulance, or OUTSIDE
 * @param {boolean} [change.late]  it left some time ago, so our estimate from now says nothing about the drive
 */
export function recordAmbulance(graph, world, { emergencyId, from, to, late = false, by }) {
  const call = findCall(world, emergencyId);
  if (to === OUTSIDE) {
    if (call.ambulanceId !== from) throw new RuleError('Someone has just changed this call. Look at it again.');
    const result = cancelEmergency(graph, world, { emergencyId, reason: 'not_needed', by });
    return patch(result, { emergency: {
      id: emergencyId, status: 'INTERRUPTED', cancelled: undefined, closed: { outcome: 'other_vehicle', by, simTime: world.simTime },
      decision: decide(call, 'ambulance', { id: OUTSIDE, code: null }, { by, late, at: world.simTime }),
    } });
  }
  const chosen = world.ambulances.find(({ id }) => id === to);
  if (chosen && chosen.id !== from && chosen.status !== 'AVAILABLE') throw new RuleError('This ambulance still has another call here. Close that one first.');
  // It has left already, whatever we know about its duty and place. Without a place it counts as silent, and the simulator must never drive it.
  const visible = chosen && chosen.mode === 'GPS' && !isLost(chosen);
  const asSent = (ambulance) => (ambulance === chosen ? { ...ambulance, duty: 'ON', mode: 'GPS', fresh: true, offMap: false } : ambulance);
  const result = reassign(graph, { ...world, ambulances: world.ambulances.map(asSent) }, { emergencyId, from, to, by });
  const { routes } = findCall(result.world, emergencyId);
  return patch(result, {
    ambulance: { id: to, duty: chosen.duty, ...(chosen.offMap !== undefined && { offMap: chosen.offMap }), ...(!visible && { fresh: false, route: null }) },
    emergency: {
      id: emergencyId, decision: decide(call, 'ambulance', { id: to, code: chosen.code }, { by, late, at: world.simTime }),
      ...(!visible && { routes: routes.with(-1, { ...routes.at(-1), seconds: null, meters: null }) }),
    },
  });
}

/** Records to which hospital the patient goes. */
export function recordHospital(graph, world, { emergencyId, from, to, by }) {
  const call = findCall(world, emergencyId);
  const result = changeHospital(graph, world, { emergencyId, from, to, by });
  const ambulance = world.ambulances.find(({ id }) => id === call.ambulanceId);
  const late = ambulance?.gps?.away >= STEP_READINGS; // it has left the patient already
  const choice = { id: to, name: world.hospitals.find(({ id }) => id === to).name };
  return patch(result, { emergency: { id: emergencyId, decision: decide(call, 'hospital', choice, { by, late, at: world.simTime }) } });
}

/** Records why people decided differently. @param {'ambulance'|'hospital'} change.part */
export function explainDecision(world, { emergencyId, part, reason }) {
  const call = findCall(world, emergencyId);
  const decision = call.decision?.[part];
  if (!decision) throw new RuleError('Record the decision first');
  if (decision.same !== false) throw new RuleError('This decision needs no reason');
  const emergency = { ...call, decision: { ...call.decision, [part]: { ...decision, reason } } };
  return { world: { ...world, emergencies: world.emergencies.map((item) => (item === call ? emergency : item)) }, events: [{ type: 'EMERGENCY_UPDATED', emergency }] };
}

/** The choices for a page, in order of their names. A drive time or a mark would give the suggestion away. */
export const ambulanceChoices = (world) => world.ambulances
  .map(({ id, code, status, emergencyId, level = null }) => ({ ambulanceId: id, code, level, busy: status !== 'AVAILABLE', emergencyId }))
  .sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }));
export const hospitalChoices = (world) => world.hospitals
  .map(({ id, name }) => ({ hospitalId: id, name }))
  .sort((a, b) => (a.name < b.name ? -1 : 1));
