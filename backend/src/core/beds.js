// Free beds. In the simulation a bed becomes free again after a while. With
// real hospitals only a person knows, so a number counts for a limited time
// after somebody reported it. After that it is unknown, and never "free".

import { RuleError } from './errors.js';

export const BED_STAY_SECONDS = 1800; // simulation only. Assumed; short, so that beds free up in a demo
export const BEDS_VALID_SECONDS = 2 * 3600; // a guess, to be agreed with the hospital

/** How many beds are free for new patients. Null: nobody knows. */
export function knownFreeBeds(world, { freeBeds, bedsAt = null }) {
  if (!world.realTime) return freeBeds;
  return bedsAt !== null && world.simTime - bedsAt <= BEDS_VALID_SECONDS ? freeBeds : null;
}

/** What people may see about the beds. bedsAt: when it was reported, also if that is too long ago. */
export const bedView = (world, hospital) => ({
  freeBeds: knownFreeBeds(world, hospital), ...(world.realTime && { bedsAt: hospital.bedsAt ?? null }),
  // Only what the hospital said, for people to read. No patient is counted against it, and nothing is decided with it.
  ...(world.realTime && hospital.freeIcuBeds != null && { freeIcuBeds: knownFreeBeds(world, { ...hospital, freeBeds: hospital.freeIcuBeds }) }),
});

/** Keeps a bed for this patient. Changes both. If no free bed is known, none is taken, and the call says so. */
export function holdBed(world, hospital, emergency) {
  delete emergency.bedUnconfirmed;
  if (knownFreeBeds(world, hospital) > 0) hospital.freeBeds -= 1;
  else emergency.bedUnconfirmed = true;
}

/** The patient does not come. A bed that was never held is not given back. */
export const giveBack = (hospital, { bedUnconfirmed }) => (
  bedUnconfirmed ? hospital : { ...hospital, freeBeds: Math.min(hospital.totalBeds, hospital.freeBeds + 1) }
);

/** The patient is in the bed. */
export const useBed = (world, hospital) => (
  world.realTime ? hospital : { ...hospital, bedsFreeAt: [...hospital.bedsFreeAt, world.simTime + BED_STAY_SECONDS] }
);

/**
 * The hospital says how many beds are free for new patients, without those who are on the way to it already.
 * @param {number|null} [freeIcuBeds]  how many of them are intensive care beds. Null: it did not say, so an older number does not stay
 */
export function reportBeds(world, id, freeBeds, freeIcuBeds = null) {
  if (!world.realTime) throw new RuleError('Beds are simulated here');
  const old = world.hospitals.find((item) => item.id === id);
  if (freeBeds > old.totalBeds) throw new RuleError('Free beds cannot be more than total beds');
  if (freeIcuBeds > freeBeds) throw new RuleError('Free ICU beds are part of the free beds, so they cannot be more');
  const hospital = { ...old, freeBeds, freeIcuBeds, bedsAt: world.simTime };
  return {
    world: { ...world, hospitals: world.hospitals.map((item) => (item === old ? hospital : item)) },
    events: [{ type: 'HOSPITAL_UPDATED', hospital }],
  };
}
