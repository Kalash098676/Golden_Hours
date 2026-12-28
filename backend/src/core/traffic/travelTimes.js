// How long each road takes right now: free-flow time x predicted slowdown for
// this hour x any congestion added by an admin.

import { distanceMeters } from '../geo.js';
import { freeFlowSeconds } from '../routing/search.js';

export const DAY_TYPES = ['weekday', 'weekend'];
export const DEFAULT_CLOCK = { dayType: 'weekday', startSeconds: 9 * 3600 }; // 09:00
const DAY_SECONDS = 24 * 3600;

/** predictions.json -> edge id -> slowdown for each hour. */
export const predictionsByEdge = ({ segments }) => new Map(segments.map(({ edgeId, ...hours }) => [edgeId, hours]));

/** Time of day in the simulated city, in seconds after midnight. */
export const secondsOfDay = ({ clock, simTime, fixedTraffic }) =>
  (clock.startSeconds + (fixedTraffic ? 0 : simTime)) % DAY_SECONDS;
export const hourOfDay = (world) => Math.floor(secondsOfDay(world) / 3600);

/** Starts the given hour now. Simulated time itself never jumps. */
export function moveClock(world, { hour, dayType = world.clock.dayType }) {
  if (hour === undefined) return { ...world.clock, dayType };
  const start = hour * 3600 - (world.simTime % DAY_SECONDS);
  return { dayType, startSeconds: (start + DAY_SECONDS) % DAY_SECONDS };
}

/** Returns a function: edge -> seconds to drive it at this moment. */
export function travelTimesNow(graph, world) {
  const hour = hourOfDay(world);
  const added = slowdownByEdge(world.congestion);
  return (edge) => {
    const predicted = graph.predictions.get(edge.id)?.[world.clock.dayType][hour] ?? 1;
    const seconds = freeFlowSeconds(edge) * predicted * (added.get(edge.id) ?? 1);
    // Never faster than the map's top speed. Otherwise the A* hint could
    // overestimate, and A* might miss the fastest route.
    return Math.max(seconds, edge.length / graph.maxSpeedMps);
  };
}

// This runs every tick, but the list rarely changes, so remember the result.
// A WeakMap forgets a list as soon as nothing else uses it.
const remembered = new WeakMap();

function slowdownByEdge(congestion) {
  let byEdge = remembered.get(congestion);
  if (!byEdge) {
    byEdge = new Map();
    for (const { edgeIds, multiplier } of congestion) {
      // Where areas overlap, the worst one counts. They do not multiply.
      for (const id of edgeIds) byEdge.set(id, Math.max(multiplier, byEdge.get(id) ?? 1));
    }
    remembered.set(congestion, byEdge);
  }
  return byEdge;
}

/** Roads with at least one point of their shape inside the circle. */
export function edgesInCircle(graph, position, radiusMeters) {
  return [...graph.edges.values()]
    .filter((edge) => edge.geometry.some((point) => distanceMeters(point, position) <= radiusMeters))
    .map((edge) => edge.id);
}
