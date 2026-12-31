// What people decide about the hospital of a call. The engine suggests one by
// itself; a real hospital can say no, and a dispatcher can choose another one.

import { bedView, giveBack, holdBed, knownFreeBeds } from './beds.js';
import { SPECIALTY_FOR_TYPE } from './dispatch.js';
import { isLost } from './duty.js';
import { startLeg } from './engine.js';
import { RuleError } from './errors.js';
import { secondsFrom } from './routing/search.js';
import { travelTimesNow } from './traffic/travelTimes.js';

/** Why a hospital cannot take a patient. A fixed list, so nobody writes patient details into it. */
export const REFUSAL_REASONS = ['no_bed', 'no_specialist', 'no_equipment', 'closed'];

export const hasRefused = ({ refusals = [] }, hospitalId) => refusals.some((refusal) => refusal.hospitalId === hospitalId);

function requireCall(world, id) {
  const emergency = world.emergencies.find((item) => item.id === id);
  if (!emergency) throw new RuleError('This emergency is already closed');
  return emergency;
}

/** The world with changed copies in place of the old ones, and the news about them. */
function replace(world, { emergency, hospitals = [], ambulance }) {
  const newest = (list, changed) => list.map((item) => changed.find(({ id }) => id === item.id) ?? item);
  return {
    world: {
      ...world,
      emergencies: newest(world.emergencies, [emergency]),
      hospitals: newest(world.hospitals, hospitals),
      ambulances: newest(world.ambulances, ambulance ? [ambulance] : []),
    },
    events: [
      { type: 'EMERGENCY_UPDATED', emergency },
      ...hospitals.map((hospital) => ({ type: 'HOSPITAL_UPDATED', hospital })),
      ...(ambulance ? [{ type: 'ROUTE_UPDATED', ambulance }] : []),
    ],
  };
}

/**
 * A real hospital accepts or refuses a patient. After a refusal the engine looks for the next hospital. Once the
 * ambulance drives there, nobody is turned around without a person: the call only shows it, and a dispatcher decides.
 * @param {string} [answer.reason]  one of REFUSAL_REASONS, for a refusal
 */
export function answerPatient(world, { emergencyId, hospitalId, accept, reason, by }) {
  if (!world.realTime) throw new RuleError('Hospitals are simulated here');
  const old = requireCall(world, emergencyId);
  if (old.hospitalId !== hospitalId) throw new RuleError('This patient is not on the way to you any more');
  const others = (old.refusals ?? []).filter((refusal) => refusal.hospitalId !== hospitalId);
  const said = { by, simTime: world.simTime };
  if (accept) return replace(world, { emergency: { ...old, refusals: others, hospitalAnswer: { accepted: true, ...said } } });

  const refusals = [...others, { hospitalId, hospitalName: old.hospitalName, reason, ...said }];
  const reserved = world.hospitals.find(({ id }) => id === hospitalId);
  const isFull = reason === 'no_bed' && { freeBeds: 0, freeIcuBeds: null, bedsAt: world.simTime };
  if (old.status === 'TO_HOSPITAL') {
    const emergency = { ...old, refusals, hospitalAnswer: { accepted: false, reason, ...said }, ...(isFull && { bedUnconfirmed: true }) };
    return replace(world, { emergency, hospitals: isFull ? [{ ...reserved, ...isFull }] : [] });
  }
  const emergency = { ...old, refusals, hospitalAnswer: null, hospitalId: null, hospitalName: null };
  delete emergency.bedUnconfirmed;
  return replace(world, { emergency, hospitals: [{ ...giveBack(reserved, old), ...isFull }] });
}

/** Every hospital for this call: the current one first, then the suitable ones, closest first. */
export function hospitalOptions(graph, world, emergencyId) {
  const emergency = requireCall(world, emergencyId);
  const ambulance = world.ambulances.find(({ id }) => id === emergency.ambulanceId);
  const onTheWay = emergency.status === 'TO_HOSPITAL';
  const isUnknown = onTheWay && (isLost(ambulance) || ambulance.offMap);
  const seconds = secondsFrom(graph, onTheWay ? ambulance.nodeId : emergency.nodeId, travelTimesNow(graph, world));
  const rank = ({ current, suitable, refused }) => (current ? 0 : suitable && !refused ? 1 : suitable ? 2 : 3);
  return world.hospitals.map((hospital) => ({
    hospitalId: hospital.id, name: hospital.name, totalBeds: hospital.totalBeds, ...bedView(world, hospital),
    seconds: isUnknown || !seconds.has(hospital.nodeId) ? null : Math.ceil(seconds.get(hospital.nodeId)),
    suitable: hospital.specialties.includes(SPECIALTY_FOR_TYPE[emergency.type]),
    refused: hasRefused(emergency, hospital.id),
    current: hospital.id === emergency.hospitalId,
  })).sort((a, b) => rank(a) - rank(b) || (a.seconds ?? Infinity) - (b.seconds ?? Infinity) || (a.name < b.name ? -1 : 1));
}

/**
 * A dispatcher sends the patient to another hospital, at any step of the call. With real hospitals every choice is
 * possible, because a person can call there and knows more than we do.
 * @param {string|null} change.from  the hospital the dispatcher saw on the call
 */
export function changeHospital(graph, world, { emergencyId, from, to, by }) {
  const old = requireCall(world, emergencyId);
  if ((old.hospitalId ?? null) !== from) throw new RuleError('Someone has just changed this call. Look at it again.');
  if (to === from) throw new RuleError('This patient already goes to this hospital');
  const chosen = world.hospitals.find(({ id }) => id === to);
  if (!chosen) throw new RuleError('This hospital is not on the list any more');
  if (!world.realTime && knownFreeBeds(world, chosen) <= 0) throw new RuleError(`${chosen.name} has no free bed`);

  const previous = world.hospitals.find(({ id }) => id === from);
  const hospital = { ...chosen };
  const emergency = {
    ...old, hospitalId: to, hospitalName: chosen.name,
    ...(old.hospitalAnswer && { hospitalAnswer: null }),
    hospitalChanges: [...(old.hospitalChanges ?? []), { from, to, by, simTime: world.simTime }],
  };
  holdBed(world, hospital, emergency);
  const onTheWay = old.status === 'TO_HOSPITAL';
  const ambulance = onTheWay && { ...world.ambulances.find(({ id }) => id === old.ambulanceId) };
  if (ambulance) startLeg(graph, ambulance, emergency, 'TO_HOSPITAL', hospital.nodeId, travelTimesNow(graph, world));
  return replace(world, { emergency, hospitals: [hospital, ...(previous ? [giveBack(previous, old)] : [])], ambulance });
}
