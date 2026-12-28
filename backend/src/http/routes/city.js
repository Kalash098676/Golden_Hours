import { Router } from 'express';

/** Data that describes the city: roads, signals, hospitals and ambulances. */
export function cityRoutes({ graph, ambulances, hospitals, runner }) {
  const router = Router();

  // The network never changes while running, so build the response once.
  const network = {
    attribution: 'OpenStreetMap contributors (ODbL)',
    nodeCount: graph.nodes.size,
    edgeCount: graph.edges.size,
    roads: roadShapes(graph),
    signals: [...graph.nodes.values()]
      .filter((node) => node.signal)
      .map(({ id, lat, lon }) => ({ id, position: [lat, lon] })),
  };

  router.get('/network', (req, res) => res.json(network));
  router.get('/ambulances', async (req, res) => res.json(await ambulances.listActive()));

  // Bed counts change during a run, so take them from the live simulation.
  router.get('/hospitals', async (req, res) => {
    const live = new Map(runner.getWorld().hospitals.map(({ id, freeBeds }) => [id, freeBeds]));
    const list = await hospitals.list();
    res.json(list.map((hospital) => ({ ...hospital, freeBeds: live.get(hospital.id) ?? hospital.freeBeds })));
  });
  return router;
}

/** One shape per road segment: a two-way road is two edges but one line. */
function roadShapes(graph) {
  const seen = new Set();
  const shapes = [];
  for (const { geometry } of graph.edges.values()) {
    const key = JSON.stringify(geometry);
    if (seen.has(JSON.stringify(geometry.toReversed()))) continue;
    seen.add(key);
    shapes.push(geometry);
  }
  return shapes;
}
