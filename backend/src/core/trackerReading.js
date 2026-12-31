// Turns a message of a GPS tracker in a vehicle into the kind of reading that phones send, see gpsQuality.js.
// The format is what Traccar forwards as JSON (forward.type=json): { position: {...}, device: { uniqueId } }.

const METERS_PER_HDOP = 5; // a rough rule: a receiver with a perfect view is wrong by about this much
const UNKNOWN_ACCURACY_M = 60; // good enough to show the ambulance, too rough to finish a step of a trip
const CLOCK_AHEAD_SECONDS = 15;

export const TRACKER_IGNORED = {
  NO_FIX: 'The tracker has no GPS signal.',
  CLOCK: 'The time of the tracker is in the future.',
};

const KMH_PER_KNOT = 1.852; // Traccar counts speed in knots
const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);

/**
 * Many trackers do not say how exact they are. "Unknown" (Traccar writes 0) must never count as exact.
 * @returns {number} metres
 */
function accuracyOf({ accuracy, attributes }) {
  if (isNumber(accuracy) && accuracy > 0) return accuracy;
  if (isNumber(attributes?.hdop) && attributes.hdop > 0) return attributes.hdop * METERS_PER_HDOP;
  return UNKNOWN_ACCURACY_M;
}

/**
 * @param {number} now  ms. A tracker has the time from the satellites, so its age can be counted with our clock.
 * @returns {null | { trackerId: string, parked: boolean, ignored?: string, position?: number[], quality?: object }}  null: not such a message
 */
export function readTrackerMessage(body, now) {
  const { position, device } = body ?? {};
  const trackerId = device?.uniqueId;
  if (!isTrackerId(trackerId) || !position || typeof position !== 'object') return null;
  const { latitude, longitude, fixTime, valid, outdated } = position;
  const parked = position.attributes?.ignition === false;
  // "outdated": Traccar repeats the last place, because the message had none.
  if (valid === false || outdated === true) return { trackerId, parked, ignored: 'NO_FIX' };
  const capturedAt = typeof fixTime === 'string' ? Date.parse(fixTime) : fixTime;
  if (!Number.isSafeInteger(capturedAt) || capturedAt < 0) return null;
  if (!isNumber(latitude) || !isNumber(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  const ageSeconds = (now - capturedAt) / 1000;
  if (ageSeconds < -CLOCK_AHEAD_SECONDS) return { trackerId, parked, ignored: 'CLOCK' };
  // Its time is also its number: a stored place that is sent later has a lower one.
  return { trackerId, parked, position: [latitude, longitude], quality: {
    source: 'TRACKER',
    accuracy: accuracyOf(position), capturedAt, sequence: capturedAt, ageSeconds, heardAt: Math.min(now, capturedAt),
    speedKmh: isNumber(position.speed) && position.speed >= 0 && position.speed < 200 ? position.speed * KMH_PER_KNOT : null,
    heading: isNumber(position.course) && position.course >= 0 && position.course <= 360 ? position.course : null,
  } };
}

/** The number on the device, usually its IMEI. */
export const isTrackerId = (id) => typeof id === 'string' && /^[A-Za-z0-9-]{4,40}$/.test(id);
