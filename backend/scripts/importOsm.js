// Downloads Indiranagar's roads from OpenStreetMap once and saves graph.json.
// Run with: npm run import:osm    (needs internet; the app itself does not)
// The areas of other hospitals are built by the server, see src/areas/buildQueue.js.

import { rename, writeFile } from 'node:fs/promises';
import { importRoads } from '../src/areas/osm.js';

const BBOX = { south: 12.9649, west: 77.627, north: 12.9919, east: 77.6546 }; // about 3 x 3 km

try {
  const graph = await importRoads(BBOX);
  // Write to a temporary file first so a crash cannot leave a half-written graph.
  const target = new URL('../data/graph.json', import.meta.url);
  const temporary = new URL('../data/graph.json.tmp', import.meta.url);
  await writeFile(temporary, JSON.stringify(graph));
  await rename(temporary, target);
  const signals = graph.nodes.filter((node) => node.signal).length;
  console.log(`Saved ${graph.nodes.length} nodes, ${graph.edges.length} edges, ${signals} signal points.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
