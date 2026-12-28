import { Router } from 'express';

/** Data that describes the city: roads, signals, hospitals and ambulances. */
export function cityRoutes({ graph, ambulances, hospitals }) {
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
  router.get('/hospitals', async (req, res) => res.json(await hospitals.list()));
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
