// Puts a real position on the roads of the simulation. The simulator then
// knows how far along its route an ambulance is, without moving it itself.

import { distanceMeters } from './geo.js';
import { RuleError } from './errors.js';
import { edgesNear } from './routing/nearby.js';
import { astar, secondsTo } from './routing/search.js';

export const ARRIVED_M = 40; // this close to the goal counts as there
export const LEFT_SCENE_M = 60; // this far from where the crew stopped counts as driving again
const FAR_AWAY_M = 500; // nobody is there yet, however wrong the GPS is
const OFF_ROUTE_M = 50; // this much farther from the route than from the nearest road
const LOOK_AHEAD_M = 500; // a phone cannot get farther along its route between two updates
const SAME_ROAD_M = 10; // both directions of a road, and roads that meet

/** Farther from every road than this, a route or a time would be made up. */
const OFF_MAP_M = 300;

const LATE_SECONDS = 10;
const STEPS = ['TO_PATIENT', 'ON_SCENE', 'TO_HOSPITAL'];

const METERS_PER_DEGREE = 111_195;

/** The closest point of a road: how far along it, and how far away from the position. */
export function projectOnEdge({ geometry, cumulative }, position) {
  const east = Math.cos((position[0] * Math.PI) / 180);
  const toMeters = ([lat, lon]) => [(lat - position[0]) * METERS_PER_DEGREE, (lon - position[1]) * METERS_PER_DEGREE * east];
  let best = { offset: 0, distance: Infinity };
  for (let i = 1; i < geometry.length; i++) {
    const [y1, x1] = toMeters(geometry[i - 1]);
    const [y2, x2] = toMeters(geometry[i]);
    const [dy, dx] = [y2 - y1, x2 - x1];
    const squared = dx * dx + dy * dy;
    const share = squared === 0 ? 0 : Math.min(1, Math.max(0, -(x1 * dx + y1 * dy) / squared));
    const distance = Math.hypot(x1 + share * dx, y1 + share * dy);
    if (distance < best.distance) {
      best = { offset: cumulative[i - 1] + share * (cumulative[i] - cumulative[i - 1]), distance };
    }
  }
  return best;
}

const nearestRoad = (graph, position) => (
  edgesNear(graph, position, OFF_MAP_M).reduce((nearest, edge) => Math.min(nearest, projectOnEdge(edge, position).distance), Infinity)
);

/** Our map has no road near this position. */
export const isOffMap = (graph, position) => nearestRoad(graph, position) > OFF_MAP_M;

/** Null outside the map. The fastest route that starts on a road at this position, in the better direction. */
export function routeFromPosition(graph, position, goalId, cost) {
  const roads = edgesNear(graph, position, OFF_MAP_M + SAME_ROAD_M).map((edge) => ({ edge, ...projectOnEdge(edge, position) }));
  const nearest = roads.reduce((least, { distance }) => Math.min(least, distance), Infinity);
  if (nearest > OFF_MAP_M) return null;
  const toGoal = secondsTo(graph, goalId, cost);
  let best = null;
  const close = roads.filter(({ distance }) => distance <= nearest + SAME_ROAD_M);
  // Beside a gate the vehicle counts as outside. Otherwise it could drive through the campus as a shortcut.
  const open = close.filter(({ edge }) => !edge.private);
  for (const { edge, offset } of open.length > 0 ? open : close) {
    const startSeconds = (1 - offset / edge.length) * cost(edge);
    const seconds = startSeconds + (toGoal.get(edge.to, edge.id) ?? Infinity);
    if (!best || seconds < best.seconds) best = { edge, offset, seconds, startSeconds };
  }
  const path = astar(graph, best.edge.to, goalId, cost, best.edge.id);
  if (!path) return null;
  return {
    route: { edgeIds: [best.edge.id, ...path.edgeIds], edgeIndex: 0, offset: best.offset },
    seconds: best.startSeconds + path.seconds,
    meters: best.edge.length - best.offset + path.meters,
  };
}

/** Moves forward along the route to this position. Null when the vehicle has left the route. */
export function followRoute(graph, route, position) {
  let best = { distance: Infinity };
  let ahead = -route.offset;
  for (let i = route.edgeIndex; i < route.edgeIds.length && ahead <= LOOK_AHEAD_M; i++) {
    const edge = graph.edges.get(route.edgeIds[i]);
    const { offset, distance } = projectOnEdge(edge, position);
    if (distance < best.distance) best = { edgeIndex: i, offset, distance };
    ahead += edge.length;
  }
  if (best.distance > OFF_MAP_M) return null;
  if (best.distance > OFF_ROUTE_M) {
    // Off the route only if another road is clearly closer: some places are far from every road.
    if (best.distance > nearestRoad(graph, position) + OFF_ROUTE_M) return null;
  }
  // A position that shakes a little must not send the vehicle backwards.
  const offset = best.edgeIndex === route.edgeIndex ? Math.max(route.offset, best.offset) : best.offset;
  return { ...route, edgeIndex: best.edgeIndex, offset };
}

/**
 * How far it still is to its goal in a straight line. Also works where the map has no roads. On the way to a patient
 * the goal is the exact place, because the crossing where the route ends can be 300 m away.
 */
function metersToGoal(graph, world, { goalId, position, status, emergencyId }) {
  const pin = status === 'TO_PATIENT' && world.emergencies.find(({ id }) => id === emergencyId)?.pin;
  const { lat, lon } = graph.nodes.get(goalId);
  return distanceMeters(position, pin || [lat, lon]);
}
export const isAtGoal = (graph, world, ambulance) => metersToGoal(graph, world, ambulance) <= ARRIVED_M;

/**
 * The driver says that a step of the trip is done, because GPS can be wrong
 * near buildings. The next tick then goes on with the trip.
 * @param {string} status  the step the driver saw, so that a second tap cannot skip the next one
 * @param {string} [emergencyId]  the call it belongs to
 * @param {number} [agoSeconds]   how long ago the button was pressed. A phone without network sends it later
 */
export function finishStep(graph, world, { ambulanceId, status, emergencyId, agoSeconds = 0 }) {
  const old = world.ambulances.find(({ id }) => id === ambulanceId);
  if (emergencyId && old?.emergencyId !== emergencyId) throw new RuleError('This call is over for you', 'CALL_OVER');
  if (!old?.emergencyId || STEPS.indexOf(status) < STEPS.indexOf(old.status)) throw new RuleError('This step is already done', 'STEP_DONE');
  if (old.status !== status) throw new RuleError('An earlier step is not finished yet', 'TOO_EARLY');
  if (old.mode !== 'GPS') throw new RuleError('The simulator drives this ambulance and does this by itself');
  // Where the phone is now says nothing about where it was then.
  if (agoSeconds < LATE_SECONDS && old.fresh && old.goalId && metersToGoal(graph, world, old) > FAR_AWAY_M) throw new RuleError('Your phone is still more than 500 metres away');
  const ambulance = { ...old, told: status, toldAt: world.simTime - agoSeconds };
  return { world: { ...world, ambulances: world.ambulances.map((item) => (item === old ? ambulance : item)) }, events: [] };
}
