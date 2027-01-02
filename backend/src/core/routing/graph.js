// The road graph in memory, with fast lookups.

import { distanceMeters } from '../geo.js';
import { buildJunctions } from '../signals/junctions.js';
import { createRules } from './ruledSearch.js';

/**
 * @param {{nodes: object[], edges: object[], bannedTurns?: [string, string][]}} data  contents of graph.json
 * @param {Map<string, {weekday: number[], weekend: number[]}>} predictions
 *   edge id -> slowdown for each hour. Empty means no traffic.
 */
export function createGraph(data, predictions = new Map()) {
  const nodes = new Map(data.nodes.map((node) => [node.id, node]));
  const edges = new Map();
  const outgoing = new Map(data.nodes.map((node) => [node.id, []]));
  const incoming = new Map(data.nodes.map((node) => [node.id, []]));
  let maxSpeedMps = 0; // A* needs the fastest speed anywhere on the map

  for (const edge of data.edges) {
    if (!nodes.has(edge.from) || !nodes.has(edge.to)) {
      throw new Error(`Edge ${edge.id} uses a node that is not in the graph`);
    }
    if (edges.has(edge.id)) throw new Error(`Edge id ${edge.id} appears twice`);
    if (!(edge.length > 0) || !(edge.speedKmh > 0)) {
      throw new Error(`Edge ${edge.id} needs a positive length and speed`);
    }
    // Distance from the start of the edge to each point of its shape.
    const cumulative = [0];
    for (let i = 1; i < edge.geometry.length; i++) {
      cumulative.push(cumulative[i - 1] + distanceMeters(edge.geometry[i - 1], edge.geometry[i]));
    }
    const full = {
      ...edge, from: nodes.get(edge.from).id, to: nodes.get(edge.to).id, geometry: sharedGeometry(edge, outgoing.get(edge.to)),
      cumulative: cumulative.slice(), length: cumulative.at(-1) || edge.length, speedMps: edge.speedKmh / 3.6,
    };
    edges.set(edge.id, full);
    outgoing.get(edge.from).push(full);
    incoming.get(edge.to).push(full);
    maxSpeedMps = Math.max(maxSpeedMps, full.speedMps);
  }

  // A list that grew with push() keeps room for more. A copy does not, and a large map has many short lists.
  for (const lists of [outgoing, incoming]) for (const [id, list] of lists) lists.set(id, list.slice());

  const graph = { nodes, edges, outgoing, incoming, maxSpeedMps };
  return { ...graph, predictions, junctions: buildJunctions(graph), rules: createRules(graph, data.bannedTurns) };
}

/** The other direction of a two-way road has the same points, so they are kept only once. This saves a lot of memory. */
function sharedGeometry({ from, geometry }, leavingItsEnd) {
  const last = geometry.length - 1;
  const other = leavingItsEnd.find((edge) => edge.to === from && edge.geometry.length === geometry.length
    && edge.geometry.every(([lat, lon], i) => lat === geometry[last - i][0] && lon === geometry[last - i][1]));
  return other ? other.geometry.toReversed() : geometry;
}

export function getNode(graph, nodeId, owner) {
  const node = graph.nodes.get(nodeId);
  if (!node) throw new Error(`${owner} is at unknown node ${nodeId}`);
  return node;
}

/** Checks every node. With about a thousand nodes this is fast enough. */
export function findNearestNode(graph, point) {
  let best = null;
  let bestDistance = Infinity;
  for (const node of graph.nodes.values()) {
    const distance = distanceMeters(point, [node.lat, node.lon]);
    if (distance < bestDistance) {
      best = node;
      bestDistance = distance;
    }
  }
  return best && { node: best, distance: bestDistance };
}

/** Joins the shapes of several edges into one line for drawing. */
export function pathGeometry(graph, edgeIds) {
  return edgeIds.flatMap((id, i) => {
    const { geometry } = graph.edges.get(id);
    return i === 0 ? geometry : geometry.slice(1); // skip the shared point
  });
}

export const MAIN_ROADS = ['primary', 'secondary', 'tertiary'];

/** Where ambulances may wait: on bigger roads, not deep inside narrow lanes. */
export function mainRoadNodes(graph) {
  const main = [...graph.edges.values()].filter(({ roadType }) => MAIN_ROADS.includes(roadType));
  return [...new Set(main.map((edge) => edge.from))];
}
