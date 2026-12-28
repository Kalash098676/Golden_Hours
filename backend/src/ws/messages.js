// Shapes the messages sent to browsers. They contain only what the UI needs.

import { pathGeometry } from '../core/routing/graph.js';

const round = (value, digits) => Number(value.toFixed(digits));

/** Small and frequent: about 5 per second. */
export function stateMessage(world, settings) {
  return {
    type: 'state',
    payload: {
      tick: world.tick,
      simTime: round(world.simTime, 1),
      ...settings,
      ambulances: world.ambulances.map(({ id, status, position, heading, speedKmh }) => ({
        id,
        status,
        position: position.map((value) => round(value, 6)), // about 10 cm
        heading: Math.round(heading),
        speedKmh,
      })),
    },
  };
}

/** Large and rare: sent once after connecting. Adds names and routes. */
export function snapshotMessage(graph, world, settings) {
  const { payload } = stateMessage(world, settings);
  return {
    type: 'snapshot',
    payload: {
      ...payload,
      ambulances: payload.ambulances.map((ambulance, i) => {
        const { code, route } = world.ambulances[i];
        return { ...ambulance, code, route: route && pathGeometry(graph, route.edgeIds) };
      }),
    },
  };
}
