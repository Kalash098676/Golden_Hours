// What a saved call says about where a patient was, and how it is hidden and
// deleted. This concerns real calls, and calls that a visitor made on a booking
// page: there the place and the phone number belong to a person. All other
// simulated patients are made up.

const isPersonal = ({ realTime, booking }) => Boolean(realTime || booking);

/** What a crew needs at the door. Everyone else asks for it, and every look is written down. */
export const patientPlaceOf = ({ place = null, pin = null, pinMeters = null, booking = null }) => ({
  place, pin, pinMeters, ...(booking && { phone: booking.phone, answers: booking.answers }),
});

/** The call without the exact place and the phone number, for everyone except its driver. */
export function hidePatient(emergency) {
  if (!isPersonal(emergency) || !(emergency.pin || emergency.place || emergency.booking)) return emergency;
  const { place, pin, pinMeters, booking, ...rest } = emergency;
  return { ...rest, ...(booking && { booked: true }), hasPatientPlace: true };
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

const OPEN = ['WAITING', 'TO_PATIENT', 'ON_SCENE', 'TO_HOSPITAL'];

/**
 * A booked call forgets its patient as soon as it is over. Null replaces what is saved already, because saving a call
 * only sets fields. That it was booked stays, for the statistics.
 */
export function forgetBooking(emergency) {
  if (!emergency.booking || OPEN.includes(emergency.status)) return emergency;
  return { ...emergency, ...withoutPatient(emergency).set, place: null, pin: null, pinMeters: null, nodeId: null, requestKey: null, booking: null, wasBooked: true };
}
