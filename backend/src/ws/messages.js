// Shapes the messages sent to browsers. They contain only what the UI needs.

import { secondsRemaining } from '../core/movement.js';
import { pathGeometry } from '../core/routing/graph.js';

const round = (value, digits) => Number(value.toFixed(digits));

/** Small and frequent: about 5 per second. */
export function stateMessage(graph, world, settings) {
  return {
    type: 'state',
    payload: {
      tick: world.tick,
      simTime: round(world.simTime, 1),
      ...settings,
      ambulances: world.ambulances.map((ambulance) => ({
        id: ambulance.id,
        status: ambulance.status,
        emergencyId: ambulance.emergencyId,
        position: ambulance.position.map((value) => round(value, 6)), // about 10 cm
        speedKmh: ambulance.speedKmh,
        atRed: ambulance.atRed,
        etaSeconds: ambulance.route && Math.ceil(secondsRemaining(graph, ambulance.route)),
      })),
      // Short on purpose, as this is sent 5 times a second:
      // [junction id, green or changing phase, state, ambulance being helped]
      signals: world.signals.map((s) => [s.junctionId, s.phase, s.state, s.corridorFor]),
    },
  };
}

/** Large and rare: everything a new client needs, sent once after connecting. */
export function snapshotMessage(graph, world, settings) {
  const { payload } = stateMessage(graph, world, settings);
  return {
    type: 'snapshot',
    payload: {
      ...payload,
      ambulances: payload.ambulances.map((ambulance, i) => ({
        ...ambulance,
        code: world.ambulances[i].code,
        route: routeShape(graph, world.ambulances[i]),
      })),
      hospitals: world.hospitals.map(({ id, name, freeBeds }) => ({ id, name, freeBeds })),
      emergencies: world.emergencies.map(publicEmergency),
    },
  };
}

/** Turns an engine event into a message. Sent only when something changes. */
export function eventMessage(graph, event) {
  switch (event.type) {
    case 'EMERGENCY_UPDATED':
      return { type: 'emergency.updated', payload: publicEmergency(event.emergency) };
    case 'ROUTE_UPDATED':
      return {
        type: 'route.updated',
        payload: { ambulanceId: event.ambulance.id, route: routeShape(graph, event.ambulance) },
      };
    case 'HOSPITAL_UPDATED':
      return {
        type: 'hospital.updated',
        payload: { id: event.hospital.id, freeBeds: event.hospital.freeBeds },
      };
    case 'SIGNAL_DECISION':
      return { type: 'signal.decision', payload: event.decision };
    default:
      throw new Error(`No message for event ${event.type}`);
  }
}

const routeShape = (graph, { route }) => (route ? pathGeometry(graph, route.edgeIds) : null);

// The browser gets route shapes separately, so it does not need the road ids.
const publicEmergency = ({ routes, ...rest }) => rest;
