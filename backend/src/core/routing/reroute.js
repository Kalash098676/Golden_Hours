// Decides whether a moving ambulance should change its route.

import { secondsRemaining } from '../movement.js';
import { astar } from './search.js';

// Both must be true. Without these limits, two similar routes could swap
// places again and again as traffic changes slightly.
export const MIN_SAVED_SECONDS = 20;
export const MIN_SAVED_SHARE = 0.1;

export function isWorthChanging(currentSeconds, newSeconds) {
  const saved = currentSeconds - newSeconds;
  return saved > MIN_SAVED_SECONDS && saved > currentSeconds * MIN_SAVED_SHARE;
}

/**
 * A clearly faster route from here, or null to stay on the current one. When a
 * dispatcher chose a slower route on purpose, `acceptedSeconds` says how much
 * slower. Only what traffic adds to that is a reason to change it.
 */
export function findBetterRoute(graph, route, cost) {
  const { edgeIds, edgeIndex, offset } = route;
  if (edgeIndex >= edgeIds.length - 1) return null; // already on the last road
  // The ambulance has to finish the road it is on before it can turn.
  const currentEdge = graph.edges.get(edgeIds[edgeIndex]);
  const goalId = graph.edges.get(edgeIds.at(-1)).to;
  const path = astar(graph, currentEdge.to, goalId, cost, currentEdge.id);
  if (!path) return null;

  const restOfEdge = secondsRemaining(graph, { edgeIds: [currentEdge.id], edgeIndex: 0, offset }, cost);
  const currentSeconds = secondsRemaining(graph, route, cost);
  const newSeconds = restOfEdge + path.seconds;
  if (!isWorthChanging(currentSeconds - (route.acceptedSeconds ?? 0), newSeconds)) return null;
  return {
    route: { edgeIds: [currentEdge.id, ...path.edgeIds], edgeIndex: 0, offset },
    seconds: newSeconds,
    savedSeconds: currentSeconds - newSeconds,
  };
}
