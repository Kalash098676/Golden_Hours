// The road graph in memory, with fast lookups.

import { distanceMeters } from '../geo.js';

/** @param {{nodes: object[], edges: object[]}} data  contents of graph.json */
export function createGraph(data) {
  const nodes = new Map(data.nodes.map((node) => [node.id, node]));
  const edges = new Map();
  const outgoing = new Map(data.nodes.map((node) => [node.id, []]));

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
    const full = { ...edge, cumulative, length: cumulative.at(-1), speedMps: edge.speedKmh / 3.6 };
    edges.set(edge.id, full);
    outgoing.get(edge.from).push(full);
  }

  return { nodes, edges, outgoing };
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

/** Throws unless every edge exists and starts where the previous one ended. */
export function assertConnectedPath(graph, edgeIds, { closed = false } = {}) {
  if (edgeIds.length === 0) throw new Error('A path needs at least one edge');
  const edges = edgeIds.map((id) => {
    const edge = graph.edges.get(id);
    if (!edge) throw new Error(`Path uses unknown edge ${id}`);
    return edge;
  });
  for (let i = 1; i < edges.length; i++) {
    if (edges[i - 1].to !== edges[i].from) throw new Error(`Path is broken before edge ${edges[i].id}`);
  }
  if (closed && edges.at(-1).to !== edges[0].from) throw new Error('Path does not end where it starts');
}

/** Joins the shapes of several edges into one line for drawing. */
export function pathGeometry(graph, edgeIds) {
  return edgeIds.flatMap((id, i) => {
    const { geometry } = graph.edges.get(id);
    return i === 0 ? geometry : geometry.slice(1); // skip the shared point
  });
}
