// Turns raw OpenStreetMap data into a directed road graph.
// Nodes are junctions, dead ends and traffic signals. Edges are the road
// segments between them. A two-way road becomes two edges.

import { distanceMeters } from '../geo.js';
import { accessOf, CLOSED, PRIVATE } from './access.js';
import { bannedPairs, readTurnRules } from './turnRules.js';

// Assumed speeds (km/h) for roads where OSM has no speed limit.
export const DEFAULT_SPEED_KMH = {
  motorway: 80,
  trunk: 60,
  primary: 50,
  secondary: 40,
  tertiary: 35,
  unclassified: 30,
  residential: 25,
  living_street: 15,
};

export function parseSpeedKmh(maxspeed, roadType) {
  const match = /^(\d+)\s*(mph)?$/.exec(maxspeed ?? '');
  if (match && Number(match[1]) > 0) {
    return match[2] ? Math.round(Number(match[1]) * 1.609) : Number(match[1]);
  }
  return DEFAULT_SPEED_KMH[roadType.replace('_link', '')] ?? 25;
}

/** Which directions can be driven, relative to the order the way was drawn. */
export function drivingDirections(tags) {
  if (tags.oneway === '-1') return { forward: false, backward: true };
  const oneWay =
    ['yes', 'true', '1'].includes(tags.oneway) ||
    (tags.junction === 'roundabout' && tags.oneway !== 'no');
  return { forward: true, backward: !oneWay };
}

/**
 * @param {object[]} elements  "elements" array from the Overpass API
 * @param {{south:number, west:number, north:number, east:number}} bbox
 * @returns {{ nodes: object[], edges: object[], bannedTurns: [string, string][], turnRules: object }}
 *   bannedTurns: pairs of edge ids that may not follow each other. turnRules: how many rules were used, see turnRules.js
 */
export function buildGraph(elements, bbox) {
  const points = new Map();
  const roads = [];
  const relations = [];
  for (const element of elements) {
    if (element.type === 'node') {
      const inside =
        element.lat >= bbox.south && element.lat <= bbox.north &&
        element.lon >= bbox.west && element.lon <= bbox.east;
      // The same node can arrive twice: keep the copy that has tags.
      if (inside && (!points.has(element.id) || element.tags)) points.set(element.id, element);
    } else if (element.type === 'way' && element.tags?.highway) {
      if (accessOf(element.tags) !== CLOSED) roads.push(element);
    } else if (element.type === 'relation') {
      relations.push(element);
    }
  }

  // Cut roads into pieces wherever they leave the area.
  const pieces = roads.flatMap((road) => splitAtMissingPoints(road, points));

  // A point becomes a graph node if it ends a piece, is shared, or has a signal.
  const useCount = new Map();
  const graphNodeIds = new Set();
  const { rules, report } = readTurnRules(relations);
  const ruledIds = new Set(rules.map(({ via }) => via)); // a U-turn can be forbidden where nothing crosses
  for (const { nodeIds } of pieces) {
    graphNodeIds.add(nodeIds[0]).add(nodeIds.at(-1));
    for (const id of nodeIds) {
      const count = (useCount.get(id) ?? 0) + 1;
      useCount.set(id, count);
      if (count > 1 || isSignal(points.get(id)) || ruledIds.has(id)) graphNodeIds.add(id);
    }
  }

  const edges = pieces.flatMap((piece) => edgesFromPiece(piece, points, graphNodeIds));

  const banned = bannedPairs(rules, report, edges, wayOf);

  const kept = keepReachable(edges, banned);
  if (banned.length > 0) report.cutOff = Math.max(0, keepReachable(edges, []).length - kept.length);
  const nodeIds = new Set(kept.flatMap(({ from, to }) => [from, to]));
  const keptIds = new Set(kept.map(({ id }) => id));
  return {
    nodes: [...nodeIds].sort((a, b) => a - b).map((id) => {
      const { lat, lon } = points.get(id);
      return { id: String(id), lat, lon, signal: isSignal(points.get(id)) };
    }),
    edges: kept.map((edge) => ({ ...edge, from: String(edge.from), to: String(edge.to) })),
    bannedTurns: banned.filter((pair) => pair.every((id) => keptIds.has(id))),
    turnRules: report,
  };
}

const wayOf = ({ id }) => Number(id.slice(0, id.indexOf('-')));

/** Only the part of the map where every place can reach every other. */
function keepReachable(edges, banned) {
  if (banned.length === 0 && !edges.some((edge) => edge.private)) {
    const reachable = largestConnectedPart(edges);
    return edges.filter((edge) => reachable.has(edge.from) && reachable.has(edge.to));
  }
  return reachableByRule(edges, banned);
}

/**
 * The same where some turns are forbidden and some roads are private. What counts is then not the crossing but the
 * road on which somebody comes. Private roads stay if they can be entered from the public ones and left again.
 */
function reachableByRule(edges, banned) {
  const leaving = new Map();
  for (const edge of edges) {
    if (leaving.has(edge.from)) leaving.get(edge.from).push(edge);
    else leaving.set(edge.from, [edge]);
  }
  const bannedAfter = new Map(banned.map(([from]) => [from, new Set()]));
  for (const [from, to] of banned) bannedAfter.get(from).add(to);
  const [after, before] = [new Map(edges.map((edge) => [edge, []])), new Map(edges.map((edge) => [edge, []]))];
  for (const edge of edges) {
    for (const next of leaving.get(edge.to) ?? []) {
      if (bannedAfter.get(edge.id)?.has(next.id)) continue;
      after.get(edge).push(next);
      before.get(next).push(edge);
    }
  }
  const publicOnly = (links) => new Map([...links].filter(([edge]) => !edge.private).map(([edge, list]) => [edge, list.filter((other) => !other.private)]));
  const main = largestPart(publicOnly(after), publicOnly(before));
  if (main.length < 2) return []; // a single road that nobody can leave is no map
  const privateFrom = (links) => {
    const found = new Set();
    const queue = [...main];
    for (const edge of queue) { // the list grows while we loop over it
      for (const other of links.get(edge)) if (other.private && !found.has(other)) { found.add(other); queue.push(other); }
    }
    return found;
  };
  const [entered, left] = [privateFrom(after), privateFrom(before)];
  const isMain = new Set(main);
  return edges.filter((edge) => isMain.has(edge) || (entered.has(edge) && left.has(edge)));
}

const isSignal = (point) => point.tags?.highway === 'traffic_signals';

function splitAtMissingPoints(road, points) {
  const pieces = [];
  let current = [];
  for (const id of [...road.nodes, null]) {
    if (id !== null && points.has(id)) {
      current.push(id);
    } else {
      if (current.length > 1) pieces.push({ road, nodeIds: current });
      current = [];
    }
  }
  return pieces;
}

function edgesFromPiece({ road, nodeIds }, points, graphNodeIds) {
  const { forward, backward } = drivingDirections(road.tags);
  const edges = [];
  let start = 0;
  for (let i = 1; i < nodeIds.length; i++) {
    if (!graphNodeIds.has(nodeIds[i])) continue;
    const segment = nodeIds.slice(start, i + 1);
    start = i;
    if (segment[0] === segment.at(-1)) continue; // a loop back to itself is no use
    if (forward) edges.push(makeEdge(road, segment, points));
    if (backward) edges.push(makeEdge(road, segment.toReversed(), points));
  }
  return edges;
}

function makeEdge(road, nodeIds, points) {
  const geometry = nodeIds.map((id) => [points.get(id).lat, points.get(id).lon]);
  let length = 0;
  for (let i = 1; i < geometry.length; i++) length += distanceMeters(geometry[i - 1], geometry[i]);
  return {
    // The second point keeps ids unique when one road links two nodes twice.
    id: `${road.id}-${nodeIds[0]}-${nodeIds[1]}`,
    from: nodeIds[0],
    to: nodeIds.at(-1),
    length: Math.max(0.01, Math.round(length * 100) / 100), // two points can be at the same place
    speedKmh: parseSpeedKmh(road.tags.maxspeed, road.tags.highway),
    roadType: road.tags.highway,
    name: road.tags.name ?? '',
    ...(accessOf(road.tags) === PRIVATE && { private: true }),
    oneWay: !Object.values(drivingDirections(road.tags)).every(Boolean),
    geometry,
  };
}

/** The crossings that can all reach each other, if turns and private roads do not matter. */
export function largestConnectedPart(edges) {
  const outgoing = new Map();
  const incoming = new Map();
  for (const { from, to } of edges) {
    for (const id of [from, to]) {
      if (!outgoing.has(id)) { outgoing.set(id, []); incoming.set(id, []); }
    }
    outgoing.get(from).push(to);
    incoming.get(to).push(from);
  }
  return new Set(largestPart(outgoing, incoming));
}

/**
 * Largest "strongly connected component", found with Kosaraju's algorithm:
 * walk the graph and record the order nodes finish, then walk the reversed
 * graph in the opposite order. Each second walk finds one component.
 */
function largestPart(outgoing, incoming) {
  const finishOrder = [];
  const visited = new Set();
  for (const id of outgoing.keys()) walk(id, outgoing, visited, finishOrder);

  let largest = [];
  const assigned = new Set();
  for (const id of finishOrder.toReversed()) {
    const component = [];
    walk(id, incoming, assigned, component);
    if (component.length > largest.length) largest = component;
  }
  return largest;
}

// Depth-first walk with its own stack, because recursion could overflow.
function walk(startId, neighbours, visited, finished) {
  if (visited.has(startId)) return;
  visited.add(startId);
  const stack = [{ id: startId, next: 0 }];
  while (stack.length > 0) {
    const top = stack.at(-1);
    const list = neighbours.get(top.id);
    if (top.next === list.length) {
      finished.push(top.id);
      stack.pop();
      continue;
    }
    const neighbour = list[top.next++];
    if (!visited.has(neighbour)) {
      visited.add(neighbour);
      stack.push({ id: neighbour, next: 0 });
    }
  }
}
