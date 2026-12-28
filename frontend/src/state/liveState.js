// Everything the live page knows, updated by server messages.
// A reducer is a pure function: (old state, message) -> new state.

export const initialState = {
  sim: null, // tick, simTime, paused, speed
  ambulances: [],
  hospitals: {}, // id -> { id, name, freeBeds }
  emergencies: [], // unfinished ones
  finished: [], // completed ones, newest first
  congestion: [], // areas slowed down by an admin
  decisions: [], // signal conflicts, newest first
};

const MAX_LISTED = 5;

export function liveReducer(state, { type, payload }) {
  switch (type) {
    case 'snapshot': {
      const { ambulances, hospitals, emergencies, signals, congestion, ...sim } = payload;
      return {
        ...state,
        sim,
        congestion,
        decisions: [], // the server may have restarted; the page loads them again
        ambulances,
        hospitals: Object.fromEntries(hospitals.map((hospital) => [hospital.id, hospital])),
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
      if (payload.status !== 'COMPLETED') {
        return { ...state, emergencies: sortByUrgency([...others, payload]) };
      }
      return {
        ...state,
        emergencies: others,
        finished: addNewest(state.finished, [payload]),
      };
    }
    case 'hospital.updated':
      return {
        ...state,
        hospitals: { ...state.hospitals, [payload.id]: { ...state.hospitals[payload.id], ...payload } },
      };
    case 'history.loaded':
      return {
        ...state,
        finished: addNewest(payload.finished, state.finished),
        decisions: addNewest(payload.decisions, state.decisions),
      };
    case 'traffic.updated':
      return { ...state, congestion: payload.congestion };
    case 'signal.decision':
      return { ...state, decisions: addNewest(state.decisions, [payload]) };
    default:
      return state;
  }
}

function sortByUrgency(emergencies) {
  return emergencies.toSorted((a, b) => a.severity - b.severity || a.times.created - b.times.created);
}

function addNewest(list, added) {
  const all = [...added, ...list];
  const firstOfEach = all.filter((item, i) => all.findIndex(({ id }) => id === item.id) === i);
  return firstOfEach.slice(0, MAX_LISTED);
}
