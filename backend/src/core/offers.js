// A real crew has to say that it takes a call. If it declines or says nothing, the next ambulance is asked. When
// nobody else is left, a dispatcher has to decide. A patient never loses the last ambulance because of silence:
// it keeps the call, and a person phones the crew.
//
// emergency.offer     { ambulanceId, at, by?, radio?, late?, acceptedAt?, acceptedBy? }
//   by: the dispatcher who chose it. radio: the crew has no phone with this page. late: somebody has to phone them
// emergency.declined  [{ ambulanceId, reason, at }], the program does not ask these again
// emergency.askPerson true: the program asks nobody else

import { giveBack } from './beds.js';
import { canDispatch } from './duty.js';
import { RuleError } from './errors.js';
import { mayServe } from './ownership.js';

export const ANSWER_SECONDS = 30; // a guess, like the number of crews
const MAX_ASKED = 3;
export const DECLINE_REASONS = ['crew_busy', 'vehicle_problem', 'other'];

export const newOffer = (world, { id, radio }, by = null) => ({
  ambulanceId: id, at: world.simTime, ...(by && { by }), ...(radio && { radio: true, late: true }),
});

export const isUnanswered = ({ status, offer }) => status === 'TO_PATIENT' && Boolean(offer) && offer.acceptedAt === undefined;
export const hasDeclined = ({ declined = [] }, { id }) => declined.some(({ ambulanceId }) => ambulanceId === id);

/** Takes the call away again. Changes the given objects, which must be copies. */
function takeBack(world, emergency, ambulance, reason) {
  emergency.declined = [...(emergency.declined ?? []), { ambulanceId: ambulance.id, reason, at: world.simTime }];
  if (emergency.offer.by || emergency.declined.length >= MAX_ASKED) emergency.askPerson = true;
  const hospital = world.hospitals.find(({ id }) => id === emergency.hospitalId);
  if (hospital) Object.assign(hospital, giveBack(hospital, emergency));
  Object.assign(emergency, {
    status: 'WAITING', ambulanceId: null, offer: null, hospitalId: null, hospitalName: null, times: { ...emergency.times, assigned: null },
    ...(emergency.hospitalAnswer && { hospitalAnswer: null }),
  });
  Object.assign(ambulance, { status: 'AVAILABLE', emergencyId: null, route: null, goalId: null, atRed: false, told: null });
  return hospital;
}

/** The answer of a crew, or of a dispatcher who has phoned them. */
export function answerOffer(world, { emergencyId, ambulanceId, accept, reason, by }) {
  const old = world.emergencies.find(({ id }) => id === emergencyId);
  if (!old || !ambulanceId || old.ambulanceId !== ambulanceId) throw new RuleError('This is not your current job');
  if (!accept && !DECLINE_REASONS.includes(reason)) throw new RuleError('Choose a reason');
  if (!isUnanswered(old)) {
    if (accept) return { world, events: [] };
    throw new RuleError('You already have this call. Phone the dispatcher.');
  }
  const emergency = { ...old };
  if (accept) {
    const { late, ...offer } = old.offer;
    emergency.offer = { ...offer, acceptedAt: world.simTime, acceptedBy: by };
    return { world: { ...world, emergencies: world.emergencies.map((item) => (item === old ? emergency : item)) }, events: [{ type: 'EMERGENCY_UPDATED', emergency }] };
  }
  const next = {
    ...world,
    ambulances: world.ambulances.map((item) => ({ ...item })),
    hospitals: world.hospitals.map((item) => ({ ...item })),
    emergencies: world.emergencies.map((item) => (item === old ? emergency : item)),
  };
  const ambulance = next.ambulances.find(({ id }) => id === ambulanceId);
  const hospital = takeBack(next, emergency, ambulance, reason);
  return {
    world: next,
    events: [{ type: 'EMERGENCY_UPDATED', emergency }, { type: 'ROUTE_UPDATED', ambulance }, ...(hospital ? [{ type: 'HOSPITAL_UPDATED', hospital }] : [])],
  };
}

/** In each tick, for a call whose crew has not answered. The objects of `world` are copies of this tick. */
export function checkOffer(world, emergency, changed) {
  const { offer } = emergency;
  if (!isUnanswered(emergency) || offer.late || world.simTime - offer.at < ANSWER_SECONDS) return;
  const isLast = (emergency.declined?.length ?? 0) + 1 >= MAX_ASKED;
  const other = world.ambulances.some((ambulance) => canDispatch(ambulance) && mayServe(world, ambulance, emergency) && !hasDeclined(emergency, ambulance));
  changed.emergencies.add(emergency);
  if (offer.by || isLast || !other) {
    emergency.offer = { ...offer, late: true };
    return;
  }
  const ambulance = world.ambulances.find(({ id }) => id === offer.ambulanceId);
  const hospital = takeBack(world, emergency, ambulance, 'no_answer');
  changed.ambulances.add(ambulance);
  if (hospital) changed.hospitals.add(hospital);
}
