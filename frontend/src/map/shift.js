// Moves a phone's real position to the simulated area. It runs on the phone, so
// the server only learns how the phone moves, and not where it really is.

import { DEFAULT_CENTRE } from './defaultArea.js';

export const MAP_CENTRE = DEFAULT_CENTRE;
const AREA_DEGREES = 0.02; // about 2 km

const metresPerDegreeEast = (latitude) => Math.cos((latitude * Math.PI) / 180);

const AROUND_CENTRE = [MAP_CENTRE[0] - AREA_DEGREES, MAP_CENTRE[1] - AREA_DEGREES, MAP_CENTRE[0] + AREA_DEGREES, MAP_CENTRE[1] + AREA_DEGREES];

/** The four sides as a list. */
export const sidesOf = ({ south, west, north, east }) => [south, west, north, east];

/** @param {number[]} [area]  [south, west, north, east], from the server */
export const isInArea = ([lat, lon], [south, west, north, east] = AROUND_CENTRE) => lat > south && lat < north && lon > west && lon < east;

/** The same movement, but starting from the middle of the map. @param {number[]} [centre]  of the area, from the server */
export function shiftToMap(position, start, centre = MAP_CENTRE) {
  const [lat, lon] = position;
  let east = lon - start[1];
  if (Math.abs(east) > 180) east -= Math.sign(east) * 360; // across the date line
  return [
    centre[0] + lat - start[0],
    centre[1] + (east * metresPerDegreeEast(start[0])) / metresPerDegreeEast(centre[0]),
  ];
}
