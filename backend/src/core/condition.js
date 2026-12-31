// How urgent a patient is. The dispatcher sets the first severity from the call.
// Once the crew is with the patient, the driver confirms or changes it.

import { RuleError } from './errors.js';

export const CRITICAL = 1;
/** Why a crew may raise a patient to critical. Codes only: the log never holds free text or names. */
export const CRITICAL_REASONS = ['unconscious', 'breathing', 'bleeding', 'chest_pain', 'stroke_signs', 'getting_worse'];

const WITH_PATIENT = ['ON_SCENE', 'TO_HOSPITAL'];
const MAX_LOG = 20; // enough for any trip, and keeps the record small

/**
 * One line of the severity log. from is null when the driver found the patient.
 * @param {string} entry.by  username of the driver
 * @param {string} entry.at  real time; simTime is the simulated one
 */
export function severityEntry({ from, to, reason = null, by, at, simTime }) {
  if (to === CRITICAL && from !== CRITICAL) {
    if (!CRITICAL_REASONS.includes(reason)) throw new RuleError('Choose why this patient is critical');
  } else if (reason !== null) {
    throw new RuleError('Only a change to critical has a reason');
  }
  return { from, to, reason, by, at, simTime };
}

/** Confirms or changes the severity of the driver's current patient. */
export function assessPatient(world, { emergencyId, ambulanceId, severity, reason, by, at, agoSeconds = 0 }) {
  const old = world.emergencies.find(({ id }) => id === emergencyId);
  // The same answer for both, so nobody learns about the jobs of others.
  if (!old || !ambulanceId || old.ambulanceId !== ambulanceId) throw new RuleError('This is not your current job', 'CALL_OVER');
  if (!WITH_PATIENT.includes(old.status)) throw new RuleError('Set the condition after you have reached the patient', 'TOO_EARLY');
  const entry = severityEntry({ from: old.severity, to: severity, reason, by, at, simTime: world.simTime - agoSeconds });
  // A second tap on the same button is not a new decision.
  if (entry.from === entry.to && old.severityLog.length > 0) return { world, events: [] };
  if (old.severityLog.length >= MAX_LOG) throw new RuleError('The condition was changed too often on this trip');

  const emergency = { ...old, severity, severityLog: [...old.severityLog, entry] };
  return {
    world: { ...world, emergencies: world.emergencies.map((item) => (item === old ? emergency : item)) },
    events: [{ type: 'EMERGENCY_UPDATED', emergency }],
  };
}
