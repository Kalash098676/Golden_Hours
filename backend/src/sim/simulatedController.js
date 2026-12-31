// A made-up signal controller: it reports about the simulated lights of our own city. It is not a real one, and it is
// the only one there is. A real one would need the permission of the city and has to report the light it really shows.

import { isGreenFor } from '../core/signals/controller.js';

export function createSimulatedController({ getWorld }) {
  const signalOf = (junctionId) => getWorld().signals.find((signal) => signal.junctionId === junctionId);
  return {
    kind: 'SIMULATED',
    send({ junctionId }) {
      if (!getWorld().corridor.enabled) return { accepted: false, reason: 'SWITCHED_OFF' };
      return signalOf(junctionId) ? { accepted: true } : { accepted: false, reason: 'UNKNOWN_JUNCTION' };
    },
    observe({ junctionId, ambulanceId, phase }) {
      const signal = signalOf(junctionId);
      if (!getWorld().corridor.enabled) return { decision: 'REJECTED', reason: 'SWITCHED_OFF' };
      if (signal.corridorFor === ambulanceId) return { decision: 'APPROVED', isGreen: isGreenFor(signal, phase) };
      return { decision: null, reason: signal.corridorFor ? 'OTHER_FIRST' : 'NORMAL_CYCLE' };
    },
  };
}
