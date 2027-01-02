// The shape of a service area: a circle that the hospital chooses, and the box around it that the road map covers.

import { distanceMeters } from '../core/geo.js';

/** The area that was there first. Its map, predictions and results are part of the program. */
export const DEFAULT_AREA = 'indiranagar';

const KM_PER_DEGREE = 111.195; // of latitude
const round = (value) => Math.round(value * 1e6) / 1e6; // about 10 cm

/** @returns {{ south: number, west: number, north: number, east: number }} */
export function boxAround([lat, lon], radiusKm) {
  const north = radiusKm / KM_PER_DEGREE;
  const east = north / Math.max(0.01, Math.cos((lat * Math.PI) / 180));
  return { south: round(lat - north), west: round(lon - east), north: round(lat + north), east: round(lon + east) };
}

/** The box with so many more km on every side. */
export function widen({ south, west, north, east }, km) {
  if (km === 0) return { south, west, north, east };
  const add = km / KM_PER_DEGREE;
  const addEast = add / Math.max(0.01, Math.cos((((south + north) / 2) * Math.PI) / 180));
  return { south: round(south - add), west: round(west - addEast), north: round(north + add), east: round(east + addEast) };
}

/** Inside the circle that the hospital chose. An area without a radius is its whole box. */
export function isInArea({ centre, radiusKm, bbox }, position) {
  if (radiusKm) return distanceMeters(centre, position) <= radiusKm * 1000;
  return position[0] >= bbox.south && position[0] <= bbox.north && position[1] >= bbox.west && position[1] <= bbox.east;
}
