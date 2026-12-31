/** Which steps are finished. The page can lose its GPS after a reload, so that step depends on this device too. */
/** @param {boolean} hasTracker  the vehicle sends its place itself */
export function setupSteps(ambulance, sharing, hasTracker = false) {
  const confirmed = !['SIMULATED', 'NEW'].includes(ambulance.duty);
  const located = confirmed && (ambulance.location === 'DEMO' || ((sharing || hasTracker) && ambulance.location === 'GPS'));
  return { confirmed, located, onDuty: located && ambulance.duty === 'ON' };
}
