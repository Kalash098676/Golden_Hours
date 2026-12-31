// What a map needs to draw the city. Pure, so the server and the public demo
// (which runs in the browser) share it.

import { routeOptions } from '../core/routing/alternatives.js';
import { locateOnEdge } from '../core/movement.js';
import { MAIN_ROADS, pathGeometry } from '../core/routing/graph.js';
import { freeFlowSeconds } from '../core/routing/search.js';
import { travelTimesNow } from '../core/traffic/travelTimes.js';

const LIGHT_DISTANCE_M = 8;

/** Roads and junctions. They never change while running. */
export function networkView(graph, roads) {
  return {
    attribution: 'OpenStreetMap contributors (ODbL)',
    nodeCount: graph.nodes.size,
    edgeCount: graph.edges.size,
    roads: roads.map(({ geometry }) => geometry),
    junctions: graph.junctions.list.map(({ id, name, position, approaches }) => ({
      id,
      name,
      position,
      // Draw each light just before the stop line, on its own road.
      approaches: approaches.map(({ edgeId, phase }) => {
        const edge = graph.edges.get(edgeId);
        return { phase, position: locateOnEdge(edge, Math.max(0, edge.length - LIGHT_DISTANCE_M)).position };
      }),
    })),
  };
}

/** What a drawn map needs to know about each road, in the same order as "roads". */
export function streetsView(roads) {
  return roads.map(({ edges: [{ name, roadType }] }) => ({ name, main: MAIN_ROADS.includes(roadType) }));
}

/** Current slowdown of each road, in the same order as "roads". */
export function trafficLevels(graph, roads, world) {
  const cost = travelTimesNow(graph, world);
  return roads.map(({ edges }) => {
    const slowdowns = edges.map((edge) => cost(edge) / freeFlowSeconds(edge));
    return Number(Math.max(...slowdowns).toFixed(2)); // the worse direction
  });
}

/** The possible routes of an ambulance, with their shapes. */
export const routeOptionsView = (graph, world, emergencyId) => routeOptions(graph, world, emergencyId).map(
  ({ edgeIds, signals, ...option }) => ({
    ...option, signals: world.realTime ? null : signals.signals, signalSeconds: world.realTime ? null : signals.seconds, path: pathGeometry(graph, edgeIds),
  }),
);
