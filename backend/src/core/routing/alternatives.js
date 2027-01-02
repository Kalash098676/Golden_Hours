// Other sensible ways for an ambulance that is driving to a patient or to a
// hospital, so that a dispatcher can compare them and choose one.

import { isLost } from '../duty.js';
import { RuleError } from '../errors.js';
import { departure, metersRemaining, secondsRemaining } from '../movement.js';
import { signalDelay } from '../signals/delay.js';
import { priorityFor } from '../signals/policy.js';
import { travelTimesNow } from '../traffic/travelTimes.js';
import { astar, routeOnto } from './search.js';

const MOST = 2;
const USED_ROAD_COSTS = 1.6; // makes the search look for other roads
const MOST_SHARED = 0.7; // more than this in common is not another way
const MOST_EXTRA = 1.6; // nobody wants a route that takes this many times as long

function requireTrip(world, emergencyId) {
  const emergency = world.emergencies.find(({ id }) => id === emergencyId);
  if (!emergency) throw new RuleError('This emergency is already closed');
  const ambulance = world.ambulances.find(({ id }) => id === emergency.ambulanceId);
  if (!ambulance?.route) throw new RuleError('No ambulance is driving for this call now');
  if (isLost(ambulance)) throw new RuleError('The phone of this ambulance is not sending its location');
  return { emergency, ambulance };
}

/** From here to the goal over one certain road. Null if that means driving in a circle. */
function routeOver(graph, ambulance, viaId, cost) {
  const start = departure(graph, ambulance, cost);
  const goalId = graph.edges.get(ambulance.route.edgeIds.at(-1)).to;
  const via = graph.edges.get(viaId);
  if (via.private) return null; // never as a shortcut
  const [before, after] = [routeOnto(graph, start.nodeId, via, cost, start.arrivedBy), astar(graph, via.to, goalId, cost, via.id)];
  if (!before || !after) return null;
  const edgeIds = [...start.edgeIds, ...before.edgeIds, ...after.edgeIds];
  const places = [graph.edges.get(edgeIds[0]).from, ...edgeIds.map((id) => graph.edges.get(id).to)];
  if (new Set(places).size < places.length) return null;
  return { edgeIds, edgeIndex: 0, offset: start.offset };
}

/**
 * The route now and up to two others. `via` names a road that only this route
 * uses; it stays the same while the ambulance drives.
 */
export function routeOptions(graph, world, emergencyId) {
  const { emergency, ambulance } = requireTrip(world, emergencyId);
  const cost = travelTimesNow(graph, world);
  const jammed = new Set(world.congestion.flatMap(({ edgeIds }) => edgeIds));
  const priority = priorityFor(emergency.severity, world.corridor);
  const describe = (route, via) => {
    const edgeIds = route.edgeIds.slice(route.edgeIndex);
    return {
      via, edgeIds,
      seconds: secondsRemaining(graph, route, cost),
      meters: metersRemaining(graph, route),
      jam: edgeIds.some((id) => jammed.has(id)),
      signals: signalDelay(graph, world.signals, edgeIds, priority),
    };
  };
  const options = [describe(ambulance.route, null)];
  const uses = new Map(options[0].edgeIds.map((id) => [id, 1]));
  const start = departure(graph, ambulance, cost);
  const goalId = graph.edges.get(ambulance.route.edgeIds.at(-1)).to;
  for (let i = 0; i < 6 && options.length <= MOST; i++) {
    const found = astar(graph, start.nodeId, goalId, (edge) => cost(edge) * USED_ROAD_COSTS ** (uses.get(edge.id) ?? 0), start.arrivedBy);
    if (!found) break;
    const fresh = found.edgeIds.filter((id) => !graph.edges.get(id).private && !options.some(({ edgeIds }) => edgeIds.includes(id)));
    found.edgeIds.forEach((id) => uses.set(id, (uses.get(id) ?? 0) + 1));
    if (fresh.length === 0) continue;
    const route = routeOver(graph, ambulance, fresh[Math.floor(fresh.length / 2)], cost);
    if (!route) continue;
    const option = describe(route, fresh[Math.floor(fresh.length / 2)]);
    const isOther = options.every(({ edgeIds }) => sharedLength(graph, option.edgeIds, edgeIds) <= MOST_SHARED);
    if (isOther && option.seconds <= options[0].seconds * MOST_EXTRA) options.push(option);
  }
  return options.map((option) => ({ ...option, current: option.via === null }));
}

/** The share of one route, by length, that another one uses too. */
function sharedLength(graph, edgeIds, others) {
  const known = new Set(others);
  const length = (ids) => ids.reduce((sum, id) => sum + graph.edges.get(id).length, 0);
  return length(edgeIds.filter((id) => known.has(id))) / length(edgeIds);
}

/** A dispatcher sends the ambulance over another road. */
export function chooseRoute(graph, world, { emergencyId, via, by }) {
  const { emergency: old, ambulance: driving } = requireTrip(world, emergencyId);
  if (!graph.edges.has(via)) throw new RuleError('This road does not exist');
  const cost = travelTimesNow(graph, world);
  const route = routeOver(graph, driving, via, cost);
  if (!route) throw new RuleError('The ambulance has passed the turn. Look at the routes again.');
  const seconds = secondsRemaining(graph, route, cost);
  const start = departure(graph, driving, cost);
  const fastest = start.seconds + astar(graph, start.nodeId, graph.edges.get(route.edgeIds.at(-1)).to, cost, start.arrivedBy).seconds;
  if (seconds > fastest * MOST_EXTRA) throw new RuleError('This route is much slower now');
  const ambulance = { ...driving, route: { ...route, acceptedSeconds: Math.max(0, seconds - fastest) } }; // see reroute.js
  const emergency = {
    ...old,
    routes: [...old.routes, { leg: driving.status, edgeIds: driving.mode === 'GPS' ? [] : route.edgeIds, seconds, chosenBy: by }],
  };
  return {
    world: {
      ...world,
      ambulances: world.ambulances.map((item) => (item === driving ? ambulance : item)),
      emergencies: world.emergencies.map((item) => (item === old ? emergency : item)),
    },
    events: [{ type: 'EMERGENCY_UPDATED', emergency }, { type: 'ROUTE_UPDATED', ambulance }],
  };
}
