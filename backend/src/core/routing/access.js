// Who may drive on a road, from its OpenStreetMap tags.

export const OPEN = 'open';
export const PRIVATE = 'private'; // only to a place on it, and never as a shortcut
export const CLOSED = 'closed';

// The later one is more specific, so it decides.
const KEYS = ['access', 'vehicle', 'motor_vehicle', 'emergency'];
const MEANING = new Map([
  ...['yes', 'permissive', 'designated', 'official', 'public'].map((value) => [value, OPEN]),
  // All of these mean: not for through traffic.
  ...['private', 'destination', 'delivery', 'customers', 'residents', 'permit', 'agricultural', 'forestry', 'military'].map((value) => [value, PRIVATE]),
  ['no', CLOSED],
]);

/** A value that says nothing about driving, such as "unknown" or emergency=landing_site, does not count. */
export function accessOf(tags) {
  let result = OPEN;
  for (const key of KEYS) result = MEANING.get(tags[key]?.split(';')[0].trim()) ?? result;
  return result;
}
