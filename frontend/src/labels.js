// Words shown for the codes the server uses.

export const TYPES = {
  accident: 'Accident',
  cardiac: 'Cardiac',
  stroke: 'Stroke',
  maternity: 'Maternity',
  other: 'Other',
};

export const SEVERITIES = { 1: 'Critical', 2: 'Serious', 3: 'Minor' };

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
