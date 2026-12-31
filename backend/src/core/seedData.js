// Decides the starting data. Pure, so the same seed always gives the same city.

import { createRng } from './rng.js';
import { findNearestNode, mainRoadNodes } from './routing/graph.js';
import { cycleSeconds, DEFAULT_TIMINGS } from './signals/controller.js';

export const AMBULANCE_COUNT = 6;

/** The logins of the demo. One password is shared by all drivers, so they never work with real ambulances. */
export const isDemoLogin = (username) => /^(dispatcher|driver\d+)$/.test(username);

/** The first logins: driver1 drives AMB-1 and so on. With real ambulances only the admin, who adds one login per person. */
export const accountsToSeed = (fleet, realOnly) => [
  { username: 'admin', role: 'admin' },
  { username: 'dispatcher', role: 'dispatcher' },
  ...fleet.map(({ id, code }) => ({ username: code.replace('AMB-', 'driver'), role: 'driver', ambulanceId: id })),
].filter(({ username }) => !realOnly || !isDemoLogin(username));

export function buildSeedData(graph, hospitalList, seed) {
  const rng = createRng(seed);

  const hospitals = hospitalList.map(({ name, position, specialties }) => {
    const totalBeds = rng.int(4, 10);
    return {
      active: true,
      name,
      position,
      nodeId: findNearestNode(graph, position).node.id, // where ambulances arrive
      specialties,
      totalBeds,
      freeBeds: rng.int(2, totalBeds),
    };
  });

  const spots = mainRoadNodes(graph);
  const ambulances = Array.from({ length: AMBULANCE_COUNT }, (_, i) => ({
    code: `AMB-${i + 1}`,
    homeNodeId: rng.pick(spots),
    active: true,
  }));

  // Different starting points, so the city's lights do not all change together.
  const signals = graph.junctions.list.map(({ id, name }) => ({
    junctionId: id,
    name,
    timings: DEFAULT_TIMINGS,
    offset: rng.int(0, cycleSeconds(DEFAULT_TIMINGS) - 1),
  }));

  return { hospitals, ambulances, signals };
}
