// Downloads Indiranagar's roads from OpenStreetMap once and saves graph.json.
// Run with: npm run import:osm    (needs internet; the app itself does not)

import { rename, writeFile } from 'node:fs/promises';
import { buildGraph } from '../src/core/routing/buildGraph.js';

const BBOX = { south: 12.9649, west: 77.627, north: 12.9919, east: 77.6546 }; // about 3 x 3 km
const ROAD_TYPES =
  'motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|' +
  'motorway_link|trunk_link|primary_link|secondary_link|tertiary_link';
const SERVERS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const area = [BBOX.south, BBOX.west, BBOX.north, BBOX.east].join(',');
const query = `[out:json][timeout:60];way["highway"~"^(${ROAD_TYPES})$"](${area});out body;>;out body qt;`;

async function download() {
  for (const server of SERVERS) {
    try {
      const response = await fetch(server, {
        method: 'POST',
        headers: { 'User-Agent': 'osm-import-script/1.0' },
        body: new URLSearchParams({ data: query }),
        signal: AbortSignal.timeout(90_000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      if (!data.elements?.length) throw new Error(data.remark ?? 'no roads returned');
      return data;
    } catch (error) {
      console.warn(`${server} failed: ${error.message}`);
    }
  }
  throw new Error('All OpenStreetMap servers failed. Try again in a few minutes.');
}

try {
  const data = await download();
  const graph = buildGraph(data.elements, BBOX);
  const meta = {
    source: 'OpenStreetMap contributors',
    license: 'ODbL, https://www.openstreetmap.org/copyright',
    dataDate: data.osm3s?.timestamp_osm_base ?? null,
    bbox: BBOX,
  };
  // Write to a temporary file first so a crash cannot leave a half-written graph.
  const target = new URL('../data/graph.json', import.meta.url);
  const temporary = new URL('../data/graph.json.tmp', import.meta.url);
  await writeFile(temporary, JSON.stringify({ meta, ...graph }));
  await rename(temporary, target);
  const signals = graph.nodes.filter((node) => node.signal).length;
  console.log(`Saved ${graph.nodes.length} nodes, ${graph.edges.length} edges, ${signals} signal points.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
