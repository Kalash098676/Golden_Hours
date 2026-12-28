// Decides the starting data. Pure, so the same seed always gives the same city.

import { createRng } from './rng.js';
import { findNearestNode } from './routing/graph.js';
import { cycleSeconds, DEFAULT_TIMINGS } from './signals/controller.js';

export const AMBULANCE_COUNT = 6;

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

  // Ambulances wait on bigger roads, not deep inside narrow lanes.
  const mainRoadNodes = [
    ...new Set(
      [...graph.edges.values()]
        .filter((edge) => ['primary', 'secondary', 'tertiary'].includes(edge.roadType))
        .map((edge) => edge.from),
    ),
  ];
  const ambulances = Array.from({ length: AMBULANCE_COUNT }, (_, i) => ({
    code: `AMB-${i + 1}`,
    homeNodeId: rng.pick(mainRoadNodes),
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
