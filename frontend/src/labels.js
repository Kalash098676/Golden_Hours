// Words shown for the codes the server uses.

export const TYPES = {
  accident: 'Accident',
  cardiac: 'Cardiac',
  stroke: 'Stroke',
  maternity: 'Maternity',
  other: 'Other',
};

export const SEVERITIES = { 1: 'Critical', 2: 'Serious', 3: 'Normal' };

/** What the signals do for each severity. The rule itself is in backend/src/core/signals/policy.js. */
export const SIGNAL_POLICY = {
  1: 'Lights turn green early',
  2: 'A green light stays on, but no other green is cut short',
  3: 'Signals follow their normal cycle',
};

/** Why a driver raised a patient to critical. */
export const REASONS = {
  unconscious: 'Unconscious',
  breathing: 'Trouble breathing',
  bleeding: 'Heavy bleeding',
  chest_pain: 'Strong chest pain',
  stroke_signs: 'Signs of a stroke',
  getting_worse: 'Quickly getting worse',
};

/** The newest line of an emergency's severity log, in words. */
export function describeAssessment({ from, to, reason, by }) {
  const change = {
    found: `Found on the way, ${SEVERITIES[to].toLowerCase()}`,
    same: `${SEVERITIES[to]} confirmed`,
    changed: `Changed from ${SEVERITIES[from]?.toLowerCase()} to ${SEVERITIES[to].toLowerCase()}`,
  }[from === null ? 'found' : from === to ? 'same' : 'changed'];
  return `${change} by ${by}${reason ? `: ${REASONS[reason].toLowerCase()}` : ''}`;
}

export const STATUSES = {
  AVAILABLE: 'Available',
  WAITING: 'Waiting for an ambulance',
  TO_PATIENT: 'To patient',
  ON_SCENE: 'On scene',
  TO_HOSPITAL: 'To hospital',
  COMPLETED: 'Completed',
};

/** Why one ambulance went first, and what the signal did about it. */
export const DECISION_ACTIONS = {
  SWITCH: 'Signal switches to it safely',
  KEEP_GREEN: 'Signal stays green for it',
  WAIT_NORMAL_GREEN: 'The other road keeps its normal green time first',
  WAIT_UNTIL_CLEAR: 'Waiting for the junction to clear',
};

export const MODELS = {
  historical_average: 'Historical average',
  linear_regression: 'Linear regression',
  random_forest: 'Random forest',
};

/** The two sides of a race, always in this order and with these colours. */
export const RACE_SERIES = [
  { name: 'Normal signals', className: 'series-normal' },
  { name: 'Green corridor', className: 'series-corridor' },
];

/** 75 -> "1:15" */
export function formatDuration(seconds) {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** 1 -> "1 second", 48.2 -> "48 seconds", 75 -> "1:15 minutes" */
export function formatSeconds(seconds) {
  const whole = Math.round(seconds);
  if (whole >= 60) return `${formatDuration(whole)} minutes`;
  return `${whole} ${whole === 1 ? 'second' : 'seconds'}`;
}

/** 3675 -> "01:01:15" */
export function formatSimTime(seconds) {
  const whole = Math.floor(seconds);
  const parts = [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60];
  return parts.map((part) => String(part).padStart(2, '0')).join(':');
}
