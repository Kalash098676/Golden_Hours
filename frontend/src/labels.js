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

/** 75 -> "1:15" */
export function formatDuration(seconds) {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}
