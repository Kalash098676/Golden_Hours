// Decides what each user may see. Drivers get only their own ambulance, route
// and current job. The filter lists what IS allowed, so a new message or field
// stays hidden from drivers until someone adds it here on purpose. Hospitals
// get nothing here: their page asks for http/hospitalView.js instead.

export function visibleTo(user, message) {
  if (user.role === 'admin' || user.role === 'dispatcher') return message;
  if (user.role !== 'driver' || !user.ambulanceId) return null;

  const { type, payload } = message;
  switch (type) {
    case 'snapshot':
      return {
        type,
        payload: {
          ...ownState(user, payload),
          emergencies: payload.emergencies.filter((emergency) => emergency.ambulanceId === user.ambulanceId).map(ownJob),
          hospitals: [],
          congestion: [],
        },
      };
    case 'state':
      return { type, payload: ownState(user, payload) };
    case 'emergency.updated':
      return payload.ambulanceId === user.ambulanceId ? { type, payload: ownJob(payload) } : null;
    case 'route.updated':
      return payload.ambulanceId === user.ambulanceId ? message : null;
    default:
      return null;
  }
}

/** Which other ambulances had the job, what a dispatcher decided, who took the call, what hospitals answered and what failed is not for drivers. */
const ownJob = ({ reassigned, cancelled, closed, problems, requestKey, createdBy, hospitalAnswer, refusals, hospitalChanges, ...job }) => job;

function ownState(user, { tick, simTime, paused, realOnly, ambulances }) {
  return {
    tick, simTime, paused, realOnly,
    ambulances: ambulances.filter(({ id }) => id === user.ambulanceId),
    signals: [],
  };
}
