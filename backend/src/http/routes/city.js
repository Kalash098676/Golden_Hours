import { Router } from 'express';
import { locateOnEdge } from '../../core/movement.js';

const LIGHT_DISTANCE_M = 8;

/** Data that describes the city: roads and junctions. */
export function cityRoutes({ graph, roads }) {
  const router = Router();

  // The network never changes while running, so build the response once.
  const network = {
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

  router.get('/network', (req, res) => res.json(network)); // any logged-in user
  return router;
}
