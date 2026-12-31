// Which way a route goes: small arrows along it.

import { metersBetween } from './places.js';

/** @returns {{ position: number[], angle: number }[]}  one arrow for each `every` metres. Angle in degrees from north, clockwise */
export function arrowsAlong(route, every = 200) {
  const arrows = [];
  let next = every / 2;
  let done = 0;
  for (let i = 1; i < route.length; i++) {
    const [from, to] = [route[i - 1], route[i]];
    const length = metersBetween(from, to);
    const east = (to[1] - from[1]) * Math.cos((from[0] * Math.PI) / 180);
    const angle = Math.round((Math.atan2(east, to[0] - from[0]) * 180) / Math.PI + 360) % 360;
    for (; next <= done + length && length > 0; next += every) {
      const part = (next - done) / length;
      arrows.push({ position: [from[0] + (to[0] - from[0]) * part, from[1] + (to[1] - from[1]) * part], angle });
    }
    done += length;
  }
  return arrows;
}
