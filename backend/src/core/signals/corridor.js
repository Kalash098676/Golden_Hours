// The green corridor: which junctions each ambulance needs soon, and who wins
// when two ambulances need different greens at the same junction.

import { freeFlowSeconds } from '../routing/search.js';

const CLEARANCE_M = 15; // still "inside" until this far past the junction

/**
 * Looks ahead along an ambulance's route and lists the junctions it will reach
 * within the threshold. The time ignores red lights on the way.
 */
export function junctionsAhead(graph, route, thresholdSeconds, cost = freeFlowSeconds) {
  const found = new Map();
  let seconds = 0;
  // The last edge is skipped: the trip ends there, so nothing is crossed.
  for (let i = route.edgeIndex; i < route.edgeIds.length - 1; i++) {
    const edge = graph.edges.get(route.edgeIds[i]);
    seconds += cost(edge) * (i === route.edgeIndex ? 1 - route.offset / edge.length : 1);
    if (seconds > thresholdSeconds) break;
    const entry = graph.junctions.entries.get(edge.id);
    if (entry && !found.has(entry.junctionId)) found.set(entry.junctionId, { ...entry, etaSeconds: seconds });
  }
  return [...found.values()];
}

/** The junction a moving ambulance is inside right now, or null. */
export function junctionOccupiedBy(graph, route) {
  if (!route || route.edgeIds.length === 0) return null;
  const edge = graph.edges.get(route.edgeIds[route.edgeIndex]);
  const from = graph.junctions.byNode.get(edge.from);
  if (!from) return null;
  const stillInside = graph.junctions.byNode.get(edge.to) === from || route.offset < CLEARANCE_M;
  return stillInside ? from : null;
}

// The ranking rules, in order. A negative result means that "a" goes first.
const RULES = [
  ['higher severity', (a, b) => a.severity - b.severity],
  ['patient on board', (a, b) => Number(b.patientOnBoard) - Number(a.patientOnBoard)],
  ['earlier arrival', (a, b) => a.etaSeconds - b.etaSeconds],
  ['lower ID', (a, b) => (a.ambulanceId < b.ambulanceId ? -1 : 1)],
];

/** Compares two requests and names the rule that decided it. */
export function compareRequests(a, b) {
  for (const [reason, compare] of RULES) {
    const result = compare(a, b);
    if (result !== 0) return { result, reason };
  }
  return { result: 0, reason: 'same ambulance' };
}

/**
 * Picks the winning request for one junction. Requests for the same phase do
 * not conflict: they share the green.
 */
export function resolveRequests(requests) {
  const ranked = requests.toSorted((a, b) => compareRequests(a, b).result);
  const winner = ranked[0];
  const loser = ranked.find((request) => request.phase !== winner.phase) ?? null;
  return { winner, loser, reason: loser && compareRequests(winner, loser).reason };
}
