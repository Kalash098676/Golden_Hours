import { SEVERITIES, TYPES } from '../labels.js';

// Everything the live page knows, updated by server messages.
// A reducer is a pure function: (old state, message) -> new state.

export const initialState = {
  sim: null, // tick, simTime, paused, speed
  ambulances: [],
  emergencies: [], // unfinished ones
  finished: [], // completed ones, newest first
  interrupted: [], // calls of the last day that ended without being followed to the end
  congestion: [], // areas slowed down by an admin
  priority: { controller: null, requests: [] }, // what signals were asked for
  decisions: [], // signal conflicts, newest first
  trips: [], // the whole way of each ambulance with a call, and its signals
  notices: [], // short messages about what just happened, newest last
};

const MAX_LISTED = 5;
const MAX_NOTICES = 3;

export function liveReducer(state, { type, payload }) {
  switch (type) {
    case 'snapshot': {
      // Only the map draws hospitals and signals, so they are left out here.
      const { ambulances, hospitals, emergencies, signals, congestion, trips = [], ...sim } = payload;
      return {
        ...state,
        trips,
        sim,
        congestion,
        decisions: [], // the server may have restarted; the page loads them again
        ambulances,
        emergencies: sortByUrgency(emergencies),
      };
    }
    case 'state': {
      const { ambulances, signals, ...sim } = payload; // only the map draws signals
      const known = new Map(state.ambulances.map((ambulance) => [ambulance.id, ambulance]));
      // Updates leave out the code to stay small, so keep it from the snapshot.
      return { ...state, sim, ambulances: ambulances.map((a) => ({ ...known.get(a.id), ...a })) };
    }
    case 'emergency.updated': {
      const others = state.emergencies.filter(({ id }) => id !== payload.id);
      const notices = addNotice(state, payload);
      if (payload.status === 'CANCELLED') return { ...state, notices, emergencies: others };
      if (payload.status === 'INTERRUPTED') return { ...state, notices, emergencies: others, interrupted: addNewest(state.interrupted, [payload]) };
      if (payload.status !== 'COMPLETED') {
        return { ...state, notices, emergencies: sortByUrgency([...others, payload]) };
      }
      return {
        ...state,
        notices,
        emergencies: others,
        finished: addNewest(state.finished, [payload]),
      };
    }
    case 'emergency.hidden': // it belongs to another hospital now
      return { ...state, emergencies: state.emergencies.filter(({ id }) => id !== payload.id) };
    case 'history.loaded':
      return {
        ...state,
        finished: addNewest(payload.finished, state.finished),
        interrupted: addNewest(payload.interrupted ?? [], state.interrupted),
        decisions: addNewest(payload.decisions, state.decisions),
      };
    case 'trip.updated': {
      const others = state.trips.filter(({ ambulanceId }) => ambulanceId !== payload.ambulanceId);
      return { ...state, trips: payload.emergencyId ? [...others, payload] : others };
    }
    case 'traffic.updated':
      return { ...state, congestion: payload.congestion };
    case 'priority.loaded':
      return { ...state, priority: payload };
    case 'priority.updated':
      return { ...state, priority: { ...state.priority, requests: payload.requests } };
    case 'signal.decision':
      return { ...state, decisions: addNewest(state.decisions, [payload]) };
    case 'restarted': // the demo begins again with an empty city
      return { ...initialState, sim: state.sim, ambulances: state.ambulances };
    case 'notice.expired':
      return { ...state, notices: state.notices.filter(({ id }) => id !== payload) };
    default:
      return state;
  }
}

/** Tells the user about a new step of an emergency. Other changes stay quiet. */
function addNotice({ notices, emergencies, ambulances }, emergency) {
  const { id, status, type, severity, ambulanceId, hospitalName } = emergency;
  const known = emergencies.find((item) => item.id === id);
  if (known && (emergency.placeChanges?.length ?? 0) > (known.placeChanges?.length ?? 0)) {
    return [...notices, { id: `${id}-place-${emergency.placeChanges.length}`, text: 'Location of the patient corrected' }].slice(-MAX_NOTICES);
  }
  if (known?.status === status && known.ambulanceId === ambulanceId) return notices;
  const code = ambulances.find((ambulance) => ambulance.id === ambulanceId)?.code;
  const patient = `${SEVERITIES[severity]?.toLowerCase()} ${TYPES[type]?.toLowerCase()} patient`;
  const text = {
    WAITING: `New call: ${patient}`,
    TO_PATIENT: `${code} is on the way to a ${patient}`,
    ON_SCENE: `${code} has reached the patient`,
    TO_HOSPITAL: `${code} is driving to ${hospitalName}`,
    COMPLETED: `${code} has arrived at ${hospitalName}`,
    CANCELLED: `Cancelled: ${patient}`,
    INTERRUPTED: `Closed by hand: ${patient}`,
  }[status];
  return text ? [...notices, { id: `${id}-${status}-${ambulanceId}`, text }].slice(-MAX_NOTICES) : notices;
}

function sortByUrgency(emergencies) {
  return emergencies.toSorted((a, b) => a.severity - b.severity || a.times.created - b.times.created);
}

function addNewest(list, added) {
  const all = [...added, ...list];
  const firstOfEach = all.filter((item, i) => all.findIndex(({ id }) => id === item.id) === i);
  return firstOfEach.slice(0, MAX_LISTED);
}
