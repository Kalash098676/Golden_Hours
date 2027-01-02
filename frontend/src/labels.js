import { BEDS_VALID_SECONDS } from '../../backend/src/core/beds.js';
// Words shown for the codes the server uses.

export const TYPES = {
  accident: 'Accident',
  cardiac: 'Cardiac',
  stroke: 'Stroke',
  maternity: 'Maternity',
  other: 'Other',
};

export const SEVERITIES = { 1: 'Critical', 2: 'Serious', 3: 'Normal' };

/** The answers of a patient on the booking page that were "yes". */
export const BOOKING_ANSWERS = { unconscious: 'Unconscious', notBreathing: 'Not breathing', chestPain: 'Chest pain', heavyBleeding: 'Heavy bleeding' };

export const ESTIMATED = 'Times are estimated, without live traffic.';
export const WAYS = { toPatient: 'To the patient', toHospital: 'To the hospital' };

/** What is on board of a real ambulance. */
export const LEVELS = { BASIC: 'Basic life support', ADVANCED: 'Advanced life support' };

/** Why a person should look at an ambulance for a critical patient again. The rule is in backend/src/core/suitability.js. */
export const DOUBTS = { BASIC: 'only basic life support', UNKNOWN: 'equipment not known' };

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

/** One line of an emergency's severity log, in words and without who decided it. */
export function describeChange({ from, to, reason }) {
  const change = {
    found: `Found on the way, ${SEVERITIES[to].toLowerCase()}`,
    same: `${SEVERITIES[to]} confirmed`,
    changed: `Changed from ${SEVERITIES[from]?.toLowerCase()} to ${SEVERITIES[to].toLowerCase()}`,
  }[from === null ? 'found' : from === to ? 'same' : 'changed'];
  return `${change}${reason ? `: ${REASONS[reason].toLowerCase()}` : ''}`;
}

export function describeAssessment({ by, reason, ...entry }) {
  const why = reason ? `: ${REASONS[reason].toLowerCase()}` : '';
  return `${describeChange(entry)} by ${by}${why}`;
}

export const STATUSES = {
  AVAILABLE: 'Available',
  WAITING: 'Waiting for an ambulance',
  TO_PATIENT: 'To patient',
  ON_SCENE: 'On scene',
  TO_HOSPITAL: 'To hospital',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  INTERRUPTED: 'Interrupted',
};

/** Why a dispatcher cancelled a call. */
export const CANCEL_REASONS = { duplicate: 'Reported twice', false_alarm: 'False alarm', not_needed: 'No longer needed' };

/** How a trip ended that a dispatcher closed by hand. */
export const CLOSE_OUTCOMES = { arrived: 'Patient is at the hospital', other_vehicle: 'Another vehicle took over', not_needed: 'No transport needed' };

/** Why a trip that seemed normal was closed. */
export const CLOSE_REASONS = {
  phone_left: 'The phone is not with the crew', steps_not_pressed: 'The crew did not press the steps', plan_changed: 'The plan changed', mistake: 'The call was a mistake',
};

/** Where exactly the patient is. */
export const PLACE_LABELS = { address: 'Address', landmark: 'Landmark', floor: 'Floor', access: 'How to get in' };
export const describeWalk = (meters) => `The pin is about ${Math.round(meters / 10) * 10} m from the end of the route.`;

export const LIVE_SECONDS = 20; // a phone that stands still tells its place about every 10 seconds
const DIRECTIONS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
export const describeDirection = (heading) => DIRECTIONS[Math.round(heading / 45) % 8];
const placeAge = (seconds) => (seconds < 60 ? `${seconds} s ago` : seconds < 3600 ? `${Math.floor(seconds / 60)} min ago` : 'more than an hour ago');

/** Where the place on the map comes from, and if it can be trusted. A simulated place is never called live. */
export function describeTracking({ location, gps, duty, status }) {
  if (duty === 'OFF' && status === 'AVAILABLE') return { text: 'OFF DUTY', tone: '', detail: 'It gets no calls. Its place on the map can be old.' };
  const from = { PHONE: 'By the phone of its driver. ', TRACKER: 'By the GPS tracker in the vehicle. ' }[gps?.source] ?? '';
  if (location === 'LOST') return { text: 'GPS SIGNAL LOST', tone: 'badge-red', detail: `${gps ? `Last place ${placeAge(gps.ageSeconds)}. ` : ''}Do not rely on the place on the map. Phone the crew.` };
  if (location !== 'GPS') return { text: 'SIMULATED', tone: '', detail: 'A made-up ambulance. No real vehicle is here.' };
  if (!gps) return { text: 'GPS', tone: 'badge-blue', detail: 'How old this place is, is not known.' };
  if (gps.ageSeconds > LIVE_SECONDS) return { text: 'STALE LOCATION', tone: 'badge-amber', detail: `Last received ${placeAge(gps.ageSeconds)}. The vehicle can be somewhere else by now.` };
  return { text: gps.source === 'PHONE' ? 'PHONE GPS' : 'LIVE GPS', tone: 'badge-green', detail: `${from}Received ${placeAge(gps.ageSeconds)}` };
}

/** What an ambulance is doing, or why it cannot get a call. */
export function describeAmbulance({ status, etaSeconds, atRed, duty, location, free, offMap }) {
  if (location === 'LOST') return status === 'AVAILABLE' ? 'No location' : `${STATUSES[status]}, no location`;
  if (atRed) return 'Waiting at red';
  if (status !== 'AVAILABLE') return STATUSES[status];
  if (offMap && duty === 'ON') return 'Outside the road map, gets no calls';
  if (!free) return { NEW: 'Waiting for its driver', OFF: 'Off duty' }[duty] ?? 'No location';
  return etaSeconds != null ? 'Free, moving' : STATUSES.AVAILABLE;
}

/** What is known about a request to a signal: words and colour. Only ACTIVE says green, and only if the controller reported it. */
export const PRIORITY_STATES = {
  SENT: ['PRIORITY REQUEST SENT', 'badge-blue'],
  ACKNOWLEDGED: ['REQUEST ACKNOWLEDGED', 'badge-blue'],
  APPROVED: ['PRIORITY APPROVED', 'badge-blue'],
  ACTIVE: ['GREEN PRIORITY ACTIVE', 'badge-green'],
  REJECTED: ['REQUEST REJECTED', 'badge-red'],
  OFFLINE: ['CONTROLLER OFFLINE', 'badge-red'],
  EXPIRED: ['REQUEST EXPIRED', 'badge-amber'],
  PASSED: ['NORMAL OPERATION', ''],
  CANCELLED: ['REQUEST CANCELLED', ''],
};
export const PRIORITY_REASONS = {
  SWITCHED_OFF: 'Priority is switched off', UNKNOWN_JUNCTION: 'The controller does not know this junction',
  OTHER_FIRST: 'Another ambulance goes first', NORMAL_CYCLE: 'The light follows its normal cycle for now',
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

/**
 * For real ambulances: 157 -> "about 3 min". Our times come from made-up traffic, so seconds would promise too much.
 * Next to it the page says that it is an estimate.
 */
export const minutesOf = (seconds) => Math.max(1, Math.round(seconds / 60));
export const formatEstimate = (seconds) => `about ${minutesOf(seconds)} min`;

/** When something was reported: 90 -> "1 min ago". */
export const describeAge = (seconds) => (seconds < 60 ? 'just now' : seconds < 5400 ? `${Math.floor(seconds / 60)} min ago` : `${Math.round(seconds / 3600)} h ago`);

/** Why a hospital cannot take a patient. */
export const REFUSAL_REASONS = { no_bed: 'No free bed', no_specialist: 'No specialist', no_equipment: 'No equipment', closed: 'Closed now' };

/** What the hospital of a real call has said. Null: there is no hospital yet. */
export function describeHospitalAnswer({ hospitalName, hospitalAnswer, bedUnconfirmed }) {
  if (!hospitalName) return null;
  if (hospitalAnswer?.accepted) return 'The hospital has accepted this patient.';
  if (hospitalAnswer) return `The hospital refused: ${REFUSAL_REASONS[hospitalAnswer.reason].toLowerCase()}. The ambulance is still driving there. Choose another hospital and call the crew.`;
  return bedUnconfirmed ? 'No free bed is confirmed there. Call the hospital.' : 'The hospital has not answered yet.';
}

/** The free beds of a hospital. bedsAt is only there for real hospitals: the second (UTC) in which a person reported the number. */
export function describeBeds({ freeBeds, freeIcuBeds, totalBeds, bedsAt, bedsHidden = false }, now = Date.now()) {
  if (bedsHidden) return 'Ask that hospital';
  if (bedsAt === undefined) return `${freeBeds} of ${totalBeds} free`;
  if (bedsAt === null) return 'Unknown, nobody has reported them';
  const age = describeAge(Math.max(0, now / 1000 - bedsAt));
  const isOld = freeBeds === null || now / 1000 - bedsAt > BEDS_VALID_SECONDS; // the map may not have heard of it yet
  return isOld ? `Unknown, last report ${age}` : `${freeBeds} of ${totalBeds} free${freeIcuBeds == null ? '' : `, ${freeIcuBeds} of them ICU`}, reported ${age}`;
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

/** What someone needs to log in, as a text to send. */
export const describeLogin = ({ username, password, address }) => `GoldenHour login\nUsername: ${username}\nPassword: ${password}\nLog in at: ${address}`;

/** Only a count. It does not say if the choices were right. */
export function describeCritical({ critical, assessed }, days) {
  if (assessed === 0) return `No patients assessed in the last ${days} days`;
  return `Chose critical for ${critical} of ${assessed} assessed ${assessed === 1 ? 'patient' : 'patients'} in the last ${days} days`;
}

/** Shadow mode. The keys are those of backend/src/core/shadow.js. */
export const DISAGREE_REASONS = {
  ambulance: { closer_in_reality: 'Mine was closer in reality', crew_busy: 'Its crew was not ready', equipment: 'Equipment or staff on board', habit: 'We always do it this way', wrong_data: 'GoldenHour had wrong data', other: 'Something else' },
  hospital: { no_bed: 'No free bed there', no_specialist: 'No specialist there', family_wish: 'Wish of the family', habit: 'We always do it this way', wrong_data: 'GoldenHour had wrong data', other: 'Something else' },
};
export const MISSED_REASONS = { too_busy: 'Too busy', forgotten: 'Forgotten', system_down: 'GoldenHour did not work', no_login: 'Nobody could log in', other: 'Something else' };
/** Why a trip is not in the error of the estimates. The keys are those of backend/src/core/shadowReport.js. */
export const LEFT_OUT = {
  not_reached: 'Still on the way, or the end of the drive was not seen', times_guessed: 'Its times had to be guessed', recorded_late: 'It was recorded after the vehicle had left', changed: 'The plan changed during the drive',
  no_estimate: 'There was no location or no road map', silent: 'The location was missing during the drive', very_short: 'The vehicle was less than a minute away',
};

/** Why a crew did not take a call. The same codes as in backend/src/core/offers.js. no_answer comes from the server. */
export const DECLINE_REASONS = { crew_busy: 'Crew is not ready', vehicle_problem: 'Problem with the vehicle', other: 'Something else' };
