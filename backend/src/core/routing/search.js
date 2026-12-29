// Finding the fastest route. The cost of an edge is its travel time in seconds.

import { distanceMeters } from '../geo.js';
import { PriorityQueue } from './priorityQueue.js';

/** Travel time with no traffic. The simulation passes in current times instead. */
export const freeFlowSeconds = (edge) => edge.length / edge.speedMps;

/** Always explores the place that is closest to the start so far. */
export function dijkstra(graph, startId, goalId, cost = freeFlowSeconds) {
  return search(graph, startId, goalId, cost, () => 0);
}

/**
 * Dijkstra plus a hint: places nearer the goal are tried first.
 * The hint is straight-line distance at the fastest speed on the map. No real
 * route can beat that, so it never overestimates and A* stays optimal.
 */
export function astar(graph, startId, goalId, cost = freeFlowSeconds) {
  const goal = graph.nodes.get(goalId);
  return search(graph, startId, goalId, cost, (id) => {
    const node = graph.nodes.get(id);
    return distanceMeters([node.lat, node.lon], [goal.lat, goal.lon]) / graph.maxSpeedMps;
  });
}

/** @returns {{edgeIds: string[], seconds: number, meters: number, nodesVisited: number} | null} */
function search(graph, startId, goalId, cost, estimate) {
  assertNodes(graph, startId, goalId);
  const bestSeconds = new Map([[startId, 0]]);
  const arrivedBy = new Map(); // node id -> the edge we used to reach it
  const finished = new Set();
  const queue = new PriorityQueue();
  queue.push(startId, estimate(startId));

  while (queue.size > 0) {
    const id = queue.pop();
    // We push a node again when we find a faster way to it, instead of changing
    // its place in the heap. The slower, older copies are skipped here.
    if (finished.has(id)) continue;
    finished.add(id);
    if (id === goalId) {
      return { ...buildPath(arrivedBy, goalId), seconds: bestSeconds.get(id), nodesVisited: finished.size };
    }
    for (const edge of graph.outgoing.get(id)) {
      if (finished.has(edge.to)) continue;
      const seconds = bestSeconds.get(id) + cost(edge);
      if (seconds < (bestSeconds.get(edge.to) ?? Infinity)) {
        bestSeconds.set(edge.to, seconds);
        arrivedBy.set(edge.to, edge);
        queue.push(edge.to, seconds + estimate(edge.to));
      }
    }
  }
  return null; // no road leads there
}

function buildPath(arrivedBy, goalId) {
  const edges = [];
  for (let edge = arrivedBy.get(goalId); edge; edge = arrivedBy.get(edge.from)) edges.push(edge);
  edges.reverse();
  return {
    edgeIds: edges.map((edge) => edge.id),
    meters: edges.reduce((sum, edge) => sum + edge.length, 0),
  };
}

/** Travel time from one node to every node it can reach. */
export function secondsFrom(graph, startId, cost = freeFlowSeconds) {
  return exploreAll(graph, [startId], cost, graph.outgoing, 'to');
}

/** Travel time to every node from whichever start is closest to it. */
export function secondsFromClosest(graph, startIds, cost = freeFlowSeconds) {
  return exploreAll(graph, startIds, cost, graph.outgoing, 'to');
}

/**
 * Travel time from every node TO one node, found by following roads backwards.
 * One search compares the whole fleet, instead of one search per ambulance.
 */
export function secondsTo(graph, goalId, cost = freeFlowSeconds) {
  return exploreAll(graph, [goalId], cost, graph.incoming, 'from');
}

function exploreAll(graph, originIds, cost, edgesAt, farEnd) {
  assertNodes(graph, ...originIds);
  const best = new Map(originIds.map((id) => [id, 0]));
  const finished = new Set();
  const queue = new PriorityQueue();
  for (const id of originIds) queue.push(id, 0);
  while (queue.size > 0) {
    const id = queue.pop();
    if (finished.has(id)) continue;
    finished.add(id);
    for (const edge of edgesAt.get(id)) {
      const seconds = best.get(id) + cost(edge);
      if (seconds < (best.get(edge[farEnd]) ?? Infinity)) {
        best.set(edge[farEnd], seconds);
        queue.push(edge[farEnd], seconds);
      }
    }
  }
  return best;
}

function assertNodes(graph, ...ids) {
  for (const id of ids) if (!graph.nodes.has(id)) throw new Error(`Unknown node ${id}`);
}
