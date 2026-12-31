// Who may help whom when hospitals bring their own ambulances. Shared: the
// closest one goes, whoever owns it. Not shared (world.ownOnly): an ambulance
// serves the patients of its own hospital. These rules bind only the program.
// A dispatcher can always decide otherwise.

import { knownFreeBeds } from './beds.js';
import { SPECIALTY_FOR_TYPE } from './dispatch.js';

/** May the program take a patient with this ambulance to this hospital? */
export const mayBring = (world, ambulance, hospitalId) => !world.ownOnly || !ambulance?.hospitalId || ambulance.hospitalId === hospitalId;

/** May the program send this ambulance to this call? */
export function mayServe(world, ambulance, { forHospital, type, refusals = [] }) {
  if (!world.ownOnly) return true;
  if (forHospital) return ambulance.hospitalId === forHospital;
  if (!ambulance.hospitalId) return true;
  const own = world.hospitals.find(({ id }) => id === ambulance.hospitalId);
  return Boolean(own) && own.specialties.includes(SPECIALTY_FOR_TYPE[type]) && knownFreeBeds(world, own) !== 0
    && !refusals.some(({ hospitalId }) => hospitalId === own.id);
}

/** Is this the business of that hospital's dispatchers? Its own call, or its own ambulance is on it. */
export const isCallOf = (hospitalId, { forHospital, ambulanceId }, ownerOf) => (
  forHospital === hospitalId || (Boolean(ambulanceId) && ownerOf(ambulanceId) === hospitalId)
);
