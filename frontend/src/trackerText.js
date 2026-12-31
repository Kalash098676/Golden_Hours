// Says in words how a GPS tracker is doing.

const WHY = {
  NO_FIX: 'no GPS signal',
  CLOCK: 'its clock is wrong',
  OLD: 'its places arrive too late',
  INACCURATE: 'too inaccurate',
  JUMP: 'its place jumped, waiting until it is stable',
  OUTSIDE_AREA: 'outside the area of this service',
};

const ago = (ms) => (ms < 60_000 ? `${Math.max(0, Math.round(ms / 1000))} s ago` : `${Math.round(ms / 60_000)} min ago`);

export function describeTracker({ goodAt, seenAt, parked, ignored }, now = Date.now()) {
  if (seenAt === null) return 'nothing received since the server started';
  const place = goodAt === null ? 'no usable place yet' : `last place ${ago(now - goodAt)}${parked ? ', engine off' : ''}`;
  return WHY[ignored] ? `${place} (${WHY[ignored]})` : place;
}
