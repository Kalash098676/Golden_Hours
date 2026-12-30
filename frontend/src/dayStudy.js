// The words and units for the experiment with whole days. All numbers come from data/days.json.

/** The study of docs/planner.json: all four with green lights. */
export const PLANNERS = {
  hospitals: 'Parked at hospitals',
  uniform: 'Planned as if all places were equal',
  demandBusy: 'Planned from expected calls',
  dynamicEager: 'Always moving to the best spots',
};

export const METHODS = {
  current: 'Current spots',
  random: 'Random spots',
  hospitals: 'Parked at hospitals',
  corridorOnly: 'Current spots + green lights',
  planned: 'Planned spots',
  both: 'Planned spots + green lights',
};

export const CONDITIONS = {
  normal: { name: 'Normal day', text: () => 'Quiet nights and busy mornings and evenings.' },
  surge: { name: 'Sudden surge', text: ({ surge }) => `${surge.factor} times as many calls for ${surge.hours} hours from ${surge.fromHour}:00.` },
  heavyTraffic: { name: 'Heavy traffic', text: ({ heavyTraffic }) => `Every road takes ${heavyTraffic.multiplier} times as long, with ${heavyTraffic.jams} jams instead of a few.` },
  fewerAmbulances: { name: 'Ambulances missing', text: ({ fewerAmbulances: { ambulances, hours, fromHour } }) => `${ambulances} ambulances are out of service for ${hours} hours from ${fromHour}:00.` },
};

const seconds = (value) => `${Math.round(value)} s`;
const percent = (value) => `${value.toFixed(1)}%`;

export const MEASURES = {
  meanResponse: { better: 'low', name: 'Average response time', of: (method) => method.meanResponse, show: seconds, text: 'From the call until an ambulance is with the patient. Shorter is better.' },
  medianResponse: { better: 'low', name: 'Median response time', of: (method) => method.medianResponse, show: seconds, text: 'Half of the patients wait less than this. Shorter is better.' },
  p90Response: { better: 'low', name: 'P90 response time', of: (method) => method.p90Response, show: seconds, text: 'Nine of ten patients wait less than this. Shorter is better.' },
  criticalResponse: { better: 'low', name: 'Average for critical patients', of: (method) => method.criticalResponse, show: seconds, text: 'Response time of critical patients only. Shorter is better.' },
  within4: { better: 'high', name: 'Reached within 4 minutes', of: (method) => method.withinTarget[0], show: percent, text: 'Share of all patients. Longer bars are better.' },
  within8: { better: 'high', name: 'Reached within 8 minutes', of: (method) => method.withinTarget[1], show: percent, text: 'Share of all patients. Longer bars are better.' },
  unserved: { better: 'low', name: 'Not reached within 30 minutes', of: (method) => method.unserved, show: (value) => String(value), text: 'Number of patients in all days together. Fewer is better.' },
  waited: { better: 'low', name: 'Had to wait for a free ambulance', of: (method) => method.waitedForAmbulance, show: (value) => String(value), text: 'Number of patients for whom no ambulance was free at first. Fewer is better.' },
  moving: { better: 'low', name: 'Driving without a patient', of: (method) => method.movingMinutesPerAmbulance, show: (value) => `${Math.round(value)} min`, text: 'Minutes per ambulance and day, back to a spot or to a better one. Shorter is better.' },
  utilization: { name: 'Ambulance utilization', of: (method) => method.utilization, show: percent, text: 'Share of the time in service with a patient’s call. Neither high nor low is better: high means little reserve.' },
  coverage: { better: 'high', name: 'Map covered', of: (method) => method.coverage, show: percent, text: 'Average share of all crossings that a free ambulance could reach within 4 minutes. Longer bars are better.' },
};

/** One cell of the comparison table. In the data, positive always means better. */
export function showDifference({ mean, confidence95: [low, high], significant }, name) {
  const [unit, better, worse] = name === 'withinTarget' ? [' points', 'more', 'fewer'] : [' s', 'faster', 'slower'];
  const verdict = significant ? (mean > 0 ? 'Clearly better' : 'Clearly worse') : 'Could be luck';
  return { change: `${Math.abs(mean).toFixed(1)}${unit} ${mean >= 0 ? better : worse}`, interval: `${low.toFixed(1)} to ${high.toFixed(1)}`, verdict };
}

/** The method with the best value, or null if no direction is better or several share it. */
export function bestOf(study, names, condition, measureKey) {
  const { better, of } = MEASURES[measureKey];
  if (!better) return null;
  const { methods } = study.conditions[condition];
  const values = Object.keys(names).map((key) => [key, of(methods[key])]);
  const target = Math[better === 'low' ? 'min' : 'max'](...values.map(([, value]) => value));
  const winners = values.filter(([, value]) => value === target);
  return winners.length === 1 ? winners[0][0] : null;
}
