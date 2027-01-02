import { gunzipSync, gzipSync } from 'node:zlib';
import { Router } from 'express';
import { networkView, streetsView } from '../cityView.js';

/** Data that describes the city: roads and junctions. */
export function cityRoutes({ graph, roads, area = null }) {
  const router = Router();
  // Made once and kept only compressed: a large area has several megabytes, and a server can hold many areas.
  // box: the service area. The map has roads around it too.
  const network = gzipSync(JSON.stringify({ ...networkView(graph, roads), streets: streetsView(roads), ...(graph.serviceBox && { box: area.bbox }) }));
  router.get('/network', (req, res) => { // any logged-in user
    res.type('json').vary('Accept-Encoding');
    if (req.acceptsEncodings('gzip')) res.set('Content-Encoding', 'gzip').end(network);
    else res.end(gunzipSync(network));
  });
  return router;
}
