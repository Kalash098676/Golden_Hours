// The caller gave a wrong place, or somebody clicked beside it. A dispatcher corrects the call that exists, because
// cancelling it would lose its waiting time and its ambulance.

import { startLeg } from './engine.js';
import { RuleError } from './errors.js';
import { distanceMeters } from './geo.js';
import { getNode } from './routing/graph.js';
import { travelTimesNow } from './traffic/travelTimes.js';

/**
 * @param {number[]} change.pin  the exact place
 * @param {string} change.nodeId  the nearest crossing, only for routing
 * @param {object|null} [change.place]  the new address. Null keeps the old one
 */
export function correctPlace(graph, world, { emergencyId, pin, nodeId, place = null, by }) {
  const old = world.emergencies.find(({ id }) => id === emergencyId);
  if (!old) throw new RuleError('This emergency is already closed');
  if (world.shadow) throw new RuleError('The suggestion was made for the old place. Cancel this call and record it again.');
  if (!['WAITING', 'TO_PATIENT'].includes(old.status)) throw new RuleError('An ambulance has already reached this patient');
  const node = getNode(graph, nodeId, `Emergency ${emergencyId}`);
  const position = [node.lat, node.lon];
  const emergency = {
    ...old, nodeId: node.id, position, pin, pinMeters: Math.round(distanceMeters(pin, position)),
    ...(place && { place }),
    // How far it moved, but not from where: the exact place is deleted later, and this stays.
    placeChanges: [...(old.placeChanges ?? []), { by, simTime: world.simTime, meters: Math.round(distanceMeters(old.pin ?? old.position, pin)) }],
  };
  const driving = old.status === 'TO_PATIENT' && world.ambulances.find(({ id }) => id === old.ambulanceId);
  const ambulance = driving && { ...driving };
  if (ambulance) startLeg(graph, ambulance, emergency, 'TO_PATIENT', node.id, travelTimesNow(graph, world));
  return {
    world: {
      ...world,
      emergencies: world.emergencies.map((item) => (item === old ? emergency : item)),
      ambulances: ambulance ? world.ambulances.map((item) => (item === driving ? ambulance : item)) : world.ambulances,
    },
    events: [{ type: 'EMERGENCY_UPDATED', emergency }, ...(ambulance ? [{ type: 'ROUTE_UPDATED', ambulance }] : [])],
  };
}
