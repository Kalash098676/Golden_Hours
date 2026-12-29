// Decides when the demo map may move by itself. Pure, so it is easy to test.

const QUIET_MS = 5000; // a visitor who just moved the map keeps their view

export const mayMoveMap = (now, lastMovedByVisitor) => now - lastMovedByVisitor >= QUIET_MS;

/**
 * Notices when an ambulance is chosen for a new patient, so the map can show both.
 * A patient who first had to wait is skipped: the map would jump much later, for no visible reason.
 * @returns {(message: { type: string, payload: any }) => object | null}  the emergency to show
 */
export function createTripWatcher() {
  const seen = new Set();
  return ({ type, payload }) => {
    if (type === 'snapshot') seen.clear();
    if (type !== 'emergency.updated' || payload.status !== 'TO_PATIENT' || seen.has(payload.id)) return null;
    seen.add(payload.id);
    return payload.times.assigned - payload.times.created <= 1 ? payload : null;
  };
}
