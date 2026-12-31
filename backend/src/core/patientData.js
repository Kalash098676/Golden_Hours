// What a saved call says about where a patient was, and how it is hidden and
// deleted. This concerns only real calls. Simulated patients are made up.

/** What a crew needs at the door. Everyone else asks for it, and every look is written down. */
export const patientPlaceOf = ({ place = null, pin = null, pinMeters = null }) => ({ place, pin, pinMeters });

/** The call without the exact place, for everyone except its driver. */
export function hidePatient(emergency) {
  if (!emergency.realTime || !(emergency.pin || emergency.place)) return emergency;
  const { place, pin, pinMeters, ...rest } = emergency;
  return { ...rest, hasPatientPlace: true };
}

/** 12.97345 -> 12.97: an area of about 1 km, for reports. */
const rough = (value) => Math.round(value * 100) / 100;

/**
 * What to change in a saved call to delete the exact place. The kind of call, its times and a rough area stay.
 * The roads of a route are deleted too, because they end at the patient.
 */
export const withoutPatient = ({ position, routes = [] }, now = new Date()) => ({
  set: { position: position?.map(rough) ?? null, routes: routes.map((route) => ({ ...route, edgeIds: [] })), patientErasedAt: now },
  unset: ['place', 'pin', 'pinMeters', 'nodeId'],
});
