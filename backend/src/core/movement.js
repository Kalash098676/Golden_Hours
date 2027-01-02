// Moves a vehicle along a list of edges.

import { bearingDegrees } from './geo.js';
import { freeFlowSeconds } from './routing/search.js';

/**
 * A route in progress: which edge we are on, and how far along it.
 * @typedef {{edgeIds: string[], edgeIndex: number, offset: number}} RouteProgress
 */

/**
 * Drives for dt seconds at each road's current speed. If an edge ends partway through
 * the step, the leftover TIME is spent on the next edge. This way no distance
 * is lost at junctions and the tick size does not change the trip time.
 *
 * @param {RouteProgress} route
 * @param {(edge: object) => number} options.cost      seconds to drive a whole edge now
 * @param {(edge: object) => boolean} options.mayPass  false = stop at the end of this edge (red light)
 * @returns {{route: RouteProgress, leftoverSeconds: number, arrived: boolean, stopped: boolean}}
 */
export function advanceAlongRoute(graph, route, dt, { cost = freeFlowSeconds, mayPass = () => true } = {}) {
  let { edgeIndex, offset } = route;
  let secondsLeft = dt;

  while (true) {
    const edge = graph.edges.get(route.edgeIds[edgeIndex]);
    const speed = edge.length / cost(edge); // metres per second
    const secondsToEnd = (edge.length - offset) / speed;
    if (secondsLeft < secondsToEnd) {
      offset += secondsLeft * speed;
      return { route: { ...route, edgeIndex, offset }, leftoverSeconds: 0, arrived: false, stopped: false };
    }
    secondsLeft -= secondsToEnd;
    if (edgeIndex === route.edgeIds.length - 1) {
      return {
        route: { ...route, edgeIndex, offset: edge.length },
        leftoverSeconds: secondsLeft,
        arrived: true,
        stopped: false,
      };
    }
    if (!mayPass(edge)) {
      return { route: { ...route, edgeIndex, offset: edge.length }, leftoverSeconds: 0, arrived: false, stopped: true };
    }
    edgeIndex += 1;
    offset = 0;
  }
}

/** Driving time left on a route, in seconds. */
export function secondsRemaining(graph, { edgeIds, edgeIndex, offset }, cost = freeFlowSeconds) {
  let seconds = 0;
  for (let i = edgeIndex; i < edgeIds.length; i++) {
    const edge = graph.edges.get(edgeIds[i]);
    const shareLeft = i === edgeIndex ? 1 - offset / edge.length : 1;
    seconds += shareLeft * cost(edge);
  }
  return seconds;
}

/** How far it still is. */
export const metersRemaining = (graph, { edgeIds, edgeIndex, offset }) => (
  edgeIds.slice(edgeIndex).reduce((sum, id) => sum + graph.edges.get(id).length, 0) - offset
);

/**
 * Where a new route can start. A moving ambulance has to finish the road it is
 * on before it can turn.
 * @returns {{ nodeId: string, edgeIds: string[], arrivedBy?: string, offset: number, seconds: number, meters: number }}
 *   arrivedBy: the road it is on, because not every turn is allowed after it
 */
export function departure(graph, { nodeId, route }, cost = freeFlowSeconds) {
  if (!route || route.edgeIds.length === 0) return { nodeId, edgeIds: [], offset: 0, seconds: 0, meters: 0 };
  const edge = graph.edges.get(route.edgeIds[route.edgeIndex]);
  return {
    nodeId: edge.to,
    edgeIds: [edge.id],
    arrivedBy: edge.id,
    offset: route.offset,
    seconds: (1 - route.offset / edge.length) * cost(edge),
    meters: edge.length - route.offset,
  };
}

/** Map position and compass heading for a distance along an edge. */
export function locateOnEdge(edge, offset) {
  const { geometry, cumulative } = edge;
  let i = 1;
  while (i < geometry.length - 1 && cumulative[i] < offset) i++;
  const [start, end] = [geometry[i - 1], geometry[i]];
  const span = cumulative[i] - cumulative[i - 1];
  const share = span === 0 ? 0 : Math.min(1, Math.max(0, (offset - cumulative[i - 1]) / span));
  return {
    position: [start[0] + (end[0] - start[0]) * share, start[1] + (end[1] - start[1]) * share],
    heading: bearingDegrees(start, end),
  };
}
