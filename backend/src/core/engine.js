// The simulation engine. It has no timer, database or network code: it is
// given a world and returns the next one. Same inputs, same outputs.

import { assertConnectedPath } from './routing/graph.js';
import { advanceAlongRoute, locateOnEdge } from './movement.js';

export const TICK_SECONDS = 0.1;

/**
 * @param {object} graph
 * @param {object[]} ambulances  { id, code, nodeId, patrolEdgeIds? }
 */
export function createWorld(graph, ambulances) {
  return {
    tick: 0,
    simTime: 0,
    ambulances: ambulances.map((ambulance) => createAmbulance(graph, ambulance)),
  };
}

function createAmbulance(graph, { id, code, nodeId, patrolEdgeIds = null }) {
  const base = { id, code, status: 'AVAILABLE' };
  if (patrolEdgeIds) {
    assertConnectedPath(graph, patrolEdgeIds, { closed: true });
    return withPosition(graph, { ...base, route: { edgeIds: patrolEdgeIds, edgeIndex: 0, offset: 0 } });
  }
  const node = graph.nodes.get(nodeId);
  if (!node) throw new Error(`Ambulance ${code} is at unknown node ${nodeId}`);
  return { ...base, route: null, position: [node.lat, node.lon], heading: 0, speedKmh: 0 };
}

/** Advances the world by one tick and reports what happened. */
export function tick(graph, world) {
  const events = [];
  const nextTick = world.tick + 1;
  return {
    world: {
      tick: nextTick,
      // Multiplying avoids the tiny errors of adding 0.1 thousands of times.
      simTime: nextTick * TICK_SECONDS,
      ambulances: world.ambulances.map((ambulance) => moveAmbulance(graph, ambulance, events)),
    },
    events,
  };
}

function moveAmbulance(graph, ambulance, events) {
  if (!ambulance.route) return ambulance;

  let step = advanceAlongRoute(graph, ambulance.route, TICK_SECONDS);
  // Phase 1: the patrol is a closed loop, so start again when it ends.
  while (step.arrived) {
    events.push({ type: 'PATROL_LAP_FINISHED', ambulanceId: ambulance.id });
    const restart = { ...step.route, edgeIndex: 0, offset: 0 };
    step = advanceAlongRoute(graph, restart, step.leftoverSeconds);
  }
  return withPosition(graph, { ...ambulance, route: step.route });
}

function withPosition(graph, ambulance) {
  const edge = graph.edges.get(ambulance.route.edgeIds[ambulance.route.edgeIndex]);
  return { ...ambulance, ...locateOnEdge(edge, ambulance.route.offset), speedKmh: edge.speedKmh };
}
