// Simulated time moves in fixed steps. Signals count whole ticks, because
// whole numbers never pick up rounding errors.
export const TICKS_PER_SECOND = 10;
export const TICK_SECONDS = 1 / TICKS_PER_SECOND;

// With real ambulances simTime is not simulated: it is the UTC time in seconds
// since 1970, given by the server. Every duration is still a simple difference.
const INDIA_AHEAD_SECONDS = 5.5 * 3600; // the whole year, there is no summer time

/** The clock of the city for a UTC time: what traffic/travelTimes.js needs for the hour and the kind of day. */
export function indiaClock(utcSeconds) {
  const day = new Date((utcSeconds + INDIA_AHEAD_SECONDS) * 1000).getUTCDay();
  return { dayType: day === 0 || day === 6 ? 'weekend' : 'weekday', startSeconds: INDIA_AHEAD_SECONDS };
}
