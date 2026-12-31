import { Router } from 'express';
import { networkView, streetsView } from '../cityView.js';

/** Data that describes the city: roads and junctions. */
export function cityRoutes({ graph, roads }) {
  const router = Router();
  const network = { ...networkView(graph, roads), streets: streetsView(roads) }; // build the response once
  router.get('/network', (req, res) => res.json(network)); // any logged-in user
  return router;
}
