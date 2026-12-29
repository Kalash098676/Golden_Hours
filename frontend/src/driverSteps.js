/** Which steps are finished. The page can lose its GPS after a reload, so that step depends on this device too. */
export function setupSteps(ambulance, sharing) {
  const confirmed = ambulance.duty !== 'SIMULATED';
  const located = confirmed && (ambulance.location === 'DEMO' || (sharing && ambulance.location === 'GPS'));
  return { confirmed, located, onDuty: located && ambulance.duty === 'ON' };
}
