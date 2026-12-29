// Reads a recorded race at any moment. Pure functions, so they are easy to test.

/** Where the ambulance is after some seconds. The track has one position per second. */
export function trackPosition(track, seconds) {
  const place = Math.min(Math.max(seconds - 1, 0), track.length - 1);
  const before = Math.floor(place);
  const [a, b] = [track[before], track[Math.min(before + 1, track.length - 1)]];
  const part = place - before;
  return [a[0] + (b[0] - a[0]) * part, a[1] + (b[1] - a[1]) * part];
}

/** What the ambulance is doing: a trip status, 'RED' while waiting, or 'DONE'. */
export const phaseAt = (phases, seconds) => phases.find(({ to }) => seconds < to)?.kind ?? 'DONE';

/** The colour a signal shows. Changes are in order, so the last one that has happened counts. */
export const lightAt = (changes, seconds) => (changes.findLast(([time]) => time <= seconds) ?? changes[0])[1];

/** Seconds since a signal turned green, or null while it is not green or has been green from the start. */
export function greenSince(changes, seconds) {
  const last = changes.findLastIndex(([time]) => time <= seconds);
  return last > 0 && changes[last][1] === 'green' ? seconds - changes[last][0] : null;
}

/** Flat map coordinates that keep shapes right for a small area. */
export function projector(positions, { x, y, width, height }) {
  const lats = positions.map(([lat]) => lat);
  const squeeze = Math.cos((lats[0] * Math.PI) / 180); // a degree east is shorter than a degree north
  const lons = positions.map(([, lon]) => lon * squeeze);
  const [south, north, west, east] = [Math.min(...lats), Math.max(...lats), Math.min(...lons), Math.max(...lons)];
  const scale = Math.min(width / (east - west), height / (north - south));
  const left = x + (width - (east - west) * scale) / 2;
  const top = y + (height - (north - south) * scale) / 2;
  return ([lat, lon]) => [left + (lon * squeeze - west) * scale, top + (north - lat) * scale];
}
