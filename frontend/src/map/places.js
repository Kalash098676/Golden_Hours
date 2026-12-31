// Finding places by name, only among what this map knows: nothing that somebody types leaves the page.

const EARTH_M = 111_195; // metres in one degree of latitude
const MAX_FOUND = 8;
const NEAR_STREET_M = 80;

export const KINDS = { ambulance: 'Ambulance', patient: 'Open call', hospital: 'Hospital', junction: 'Junction with signals', street: 'Street', point: 'Coordinates' };

const simple = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Metres on a flat map, exact enough inside one city. */
export function metersBetween([lat1, lon1], [lat2, lon2]) {
  const east = Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180);
  return Math.hypot(lat2 - lat1, (lon2 - lon1) * east) * EARTH_M;
}

/** Hospitals, junctions and streets: they stay the same while the page is open. */
export function fixedPlaces({ roads, streets = [], junctions }, hospitals) {
  const byName = new Map();
  streets.forEach(({ name }, i) => {
    if (!name) return;
    const road = roads[i];
    const length = metersBetween(road[0], road.at(-1));
    if (length > (byName.get(name)?.length ?? -1)) byName.set(name, { length, position: road[Math.floor(road.length / 2)] });
  });
  return [
    ...hospitals.map(({ id, name, position }) => ({ kind: 'hospital', id, name, position })),
    ...junctions.map(({ id, name, position }) => ({ kind: 'junction', id, name, position })),
    ...[...byName].map(([name, { position }]) => ({ kind: 'street', id: name, name, position })),
  ];
}

/** "12.97, 77.64" */
function readPoint(text) {
  const match = text.trim().match(/^(-?\d{1,2}(?:\.\d+)?)[,\s]+(-?\d{1,3}(?:\.\d+)?)$/);
  const position = match && [Number(match[1]), Number(match[2])];
  return position && Math.abs(position[0]) <= 90 && Math.abs(position[1]) <= 180 ? position : null;
}

/** The best matches first: names that begin with the words, then the rest. */
export function findPlaces(text, places) {
  const point = readPoint(text);
  if (point) return [{ kind: 'point', id: 'point', name: point.join(', '), position: point }];
  const words = simple(text);
  if (words.length < 2) return [];
  return places
    .map((place) => ({ place, name: simple(place.name) }))
    .filter(({ name }) => words.split(' ').every((word) => name.includes(word)))
    .sort((a, b) => Number(b.name.startsWith(words)) - Number(a.name.startsWith(words)))
    .slice(0, MAX_FOUND)
    .map(({ place }) => place);
}

function metersToLine(position, start, end) {
  const east = Math.cos((position[0] * Math.PI) / 180);
  const [ay, ax] = [start[0] - position[0], (start[1] - position[1]) * east];
  const [dy, dx] = [end[0] - start[0], (end[1] - start[1]) * east];
  const squared = dx * dx + dy * dy;
  const share = squared === 0 ? 0 : Math.min(1, Math.max(0, -(ax * dx + ay * dy) / squared));
  return Math.hypot(ax + share * dx, ay + share * dy) * EARTH_M;
}

/** The street that a place is on, or null: better nothing than a wrong name. */
export function streetAt(position, { roads, streets = [] }) {
  let best = { name: null, meters: NEAR_STREET_M };
  streets.forEach(({ name }, i) => {
    if (!name) return;
    for (let k = 1; k < roads[i].length; k++) {
      const meters = metersToLine(position, roads[i][k - 1], roads[i][k]);
      if (meters < best.meters) best = { name, meters };
    }
  });
  return best.name;
}

/** How far outside the area with our roads a place is. 0: inside. */
export function metersOutside([lat, lon], roads) {
  let [south, west, north, east] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const road of roads) {
    for (const [y, x] of road) {
      [south, west, north, east] = [Math.min(south, y), Math.min(west, x), Math.max(north, y), Math.max(east, x)];
    }
  }
  return metersBetween([lat, lon], [Math.min(north, Math.max(south, lat)), Math.min(east, Math.max(west, lon))]);
}

export const formatMeters = (meters) => (meters < 1000 ? `${Math.round(meters / 10) * 10} m` : `${(meters / 1000).toFixed(1)} km`);
