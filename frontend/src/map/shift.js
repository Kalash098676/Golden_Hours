// Moves a phone's real position to the simulated area. It runs on the phone, so
// the server only learns how the phone moves, and not where it really is.

export const MAP_CENTRE = [12.9784, 77.6408];
const AREA_DEGREES = 0.02; // about 2 km

const metresPerDegreeEast = (latitude) => Math.cos((latitude * Math.PI) / 180);

const AROUND_CENTRE = [MAP_CENTRE[0] - AREA_DEGREES, MAP_CENTRE[1] - AREA_DEGREES, MAP_CENTRE[0] + AREA_DEGREES, MAP_CENTRE[1] + AREA_DEGREES];

/** @param {number[]} [area]  [south, west, north, east], from the server */
export const isInArea = ([lat, lon], [south, west, north, east] = AROUND_CENTRE) => lat > south && lat < north && lon > west && lon < east;

/** The same movement, but starting from the middle of the map. */
export function shiftToMap(position, start) {
  const [lat, lon] = position;
  let east = lon - start[1];
  if (Math.abs(east) > 180) east -= Math.sign(east) * 360; // across the date line
  return [
    MAP_CENTRE[0] + lat - start[0],
    MAP_CENTRE[1] + (east * metresPerDegreeEast(start[0])) / metresPerDegreeEast(MAP_CENTRE[0]),
  ];
}
