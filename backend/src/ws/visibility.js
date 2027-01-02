// Decides what each user may see. Drivers get only their own ambulance, route
// and current job. The filter lists what IS allowed, so a new message or field
// stays hidden from drivers until someone adds it here on purpose. Hospitals
// get nothing here: their page asks for http/hospitalView.js instead.

import { hidePatient } from '../core/patientData.js';
import { hideSuggestion } from '../core/shadow.js';
import { isCallOf } from '../core/ownership.js';
import { hideBeds, scopeOf } from '../http/scope.js';

const forStaff = (emergency) => hideSuggestion(hidePatient(emergency));

/** Staff ask for the exact place of a real patient when they need it, so that every look is written down. */
function withoutPlaces(message) {
  if (message?.type === 'emergency.updated') {
    const payload = forStaff(message.payload);
    return payload === message.payload ? message : { ...message, payload };
  }
  if (message?.type !== 'snapshot') return message;
  return { ...message, payload: { ...message.payload, emergencies: message.payload.emergencies.map(forStaff) } };
}

export function visibleTo(user, message, ownerOf = () => null) {
  if (scopeOf(user)) return withoutPlaces(visibleToHospital(scopeOf(user), message, ownerOf));
  if (user.role === 'admin' || user.role === 'dispatcher') return withoutPlaces(message);
  if (user.role !== 'driver' || !user.ambulanceId) return null;

  const { type, payload } = message;
  switch (type) {
    case 'snapshot':
      return {
        type,
        payload: {
          ...ownState(user, payload),
          emergencies: payload.emergencies.filter((emergency) => emergency.ambulanceId === user.ambulanceId).map(ownJob),
          ...(payload.trips && { trips: payload.trips.filter(({ ambulanceId }) => ambulanceId === user.ambulanceId) }),
          hospitals: [],
          congestion: [],
        },
      };
    case 'state':
      return { type, payload: ownState(user, payload) };
    case 'emergency.updated':
      return payload.ambulanceId === user.ambulanceId ? { type, payload: ownJob(payload) } : null;
    case 'route.updated':
    case 'trip.updated':
      return payload.ambulanceId === user.ambulanceId ? message : null;
    default:
      return null;
  }
}

/** For a dispatcher of one hospital. ownerOf: ambulance id -> the hospital that it belongs to. */
function visibleToHospital(hospitalId, message, ownerOf) {
  const { type, payload } = message;
  const isOwn = (ambulanceId) => ownerOf(ambulanceId) === hospitalId;
  switch (type) {
    case 'snapshot':
      return {
        type,
        payload: {
          ...payload,
          ambulances: payload.ambulances.filter(({ id }) => isOwn(id)),
          emergencies: payload.emergencies.filter((emergency) => isCallOf(hospitalId, emergency, ownerOf)),
          hospitals: hideBeds({ role: 'dispatcher', hospitalId }, payload.hospitals, ({ id }) => id),
          signals: [],
          ...(payload.trips && { trips: payload.trips.filter(({ ambulanceId }) => isOwn(ambulanceId)) }),
        },
      };
    case 'state':
      return { type, payload: { ...payload, ambulances: payload.ambulances.filter(({ id }) => isOwn(id)), signals: [] } };
    case 'emergency.updated':
      if (isCallOf(hospitalId, payload, ownerOf)) return message;
      // It went to an ambulance of another hospital, so the page has to forget it.
      return isOwn(payload.reassigned?.at(-1)?.from) ? { type: 'emergency.hidden', payload: { id: payload.id } } : null;
    case 'route.updated':
    case 'trip.updated':
      return isOwn(payload.ambulanceId) ? message : null;
    case 'hospital.updated':
      return payload.id === hospitalId ? message : null;
    case 'traffic.updated':
    case 'area.changed':
      return message;
    default:
      return null;
  }
}

/** Which other ambulances had the job, what a dispatcher decided, who took the call, what hospitals answered and what failed is not for drivers. */
const ownJob = ({ reassigned, cancelled, closed, problems, requestKey, createdBy, forHospital, noOwnAmbulance, hospitalAnswer, refusals, hospitalChanges, suggestion, decision, silences, declined, askPerson, booking, ...job }) => (
  booking ? { ...job, booking: { phone: booking.phone, answers: booking.answers } } : job // without the link of the patient
);

function ownState(user, { tick, simTime, paused, realOnly, ambulances }) {
  return {
    tick, simTime, paused, realOnly,
    ambulances: ambulances.filter(({ id }) => id === user.ambulanceId),
    signals: [],
  };
}
