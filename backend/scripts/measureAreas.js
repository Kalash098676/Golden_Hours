// How much memory and time does an area need, by its radius? Needs no database and saves nothing in the project.
// Run: node --expose-gc scripts/measureAreas.js <file> [margin in km, 1 if it is left out]
// The file is an answer of OpenStreetMap for a radius of 5 km and the margin, as { c: [lat, lon], d: answer }. Smaller areas are cut out of it.

import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { boxAround, widen } from '../src/areas/geometry.js';
import { countRoads } from '../src/areas/buildArea.js';
import { graphFrom } from '../src/areas/osm.js';
import { chooseAmbulance } from '../src/core/dispatch.js';
import { createEmergency, createWorld, tick } from '../src/core/engine.js';
import { createGraph, findNearestNode } from '../src/core/routing/graph.js';
import { networkView, streetsView } from '../src/http/cityView.js';
import { roadShapes } from '../src/http/roadShapes.js';
import { stateMessage } from '../src/ws/messages.js';

const { c: centre, d: answer } = JSON.parse(await readFile(process.argv[2], 'utf8'));
const margin = Number(process.argv[3] ?? 1);
const clock = (action) => { const start = performance.now(); const result = action(); return [performance.now() - start, result]; };
const used = () => { globalThis.gc(); globalThis.gc(); return process.memoryUsage().heapUsed / 1e6; };
const rows = [];
for (const radius of [1, 2, 3, 4, 5]) {
  const [buildMs, data] = clock(() => graphFrom(answer, widen(boxAround(centre, radius), margin)));
  const text = JSON.stringify(data);
  const file = gzipSync(text);
  const before = used();
  const [loadMs, graph] = clock(() => createGraph(JSON.parse(text)));
  const roads = roadShapes(graph);
  const network = gzipSync(JSON.stringify({ ...networkView(graph, roads), streets: streetsView(roads) }));
  const memory = used() - before;
  const nodes = [...graph.nodes.values()];
  const place = (i) => nodes[(i * 7919) % nodes.length].id;
  let world = createWorld(graph, {
    ambulances: [1, 2, 3, 4, 5].map((i) => ({ id: `a${i}`, code: `AMB-${i}`, nodeId: place(i) })),
    hospitals: [{ id: 'h', name: 'H', nodeId: findNearestNode(graph, centre).node.id, specialties: ['general'], totalBeds: 50, freeBeds: 50 }],
  });
  const idle = clock(() => { for (let i = 0; i < 100; i++) ({ world } = tick(graph, world)); })[0] / 100;
  const choices = Array.from({ length: 15 }, (_, i) => clock(() => chooseAmbulance(graph, world.ambulances, place(i + 50)))[0]).sort((a, b) => a - b);
  const calls = [];
  for (let i = 0; i < 5; i++) {
    world = createEmergency(graph, world, { id: `c${i}`, type: 'other', severity: 1, nodeId: place(i + 50) }).world;
    calls.push(clock(() => { ({ world } = tick(graph, world)); })[0]);
  }
  const busy = clock(() => { for (let i = 0; i < 100; i++) ({ world } = tick(graph, world)); })[0] / 100;
  const message = clock(() => { for (let i = 0; i < 50; i++) JSON.stringify(stateMessage(graph, world, {})); })[0] / 50;
  rows.push({
    'radius km': radius, nodes: nodes.length, roads: graph.edges.size, 'one way or both': countRoads(graph), signals: graph.junctions.list.length, 'memory MB': memory.toFixed(1), 'saved MB': (file.length / 1e6).toFixed(2), 'map sent MB': (network.length / 1e6).toFixed(2),
    'build ms': Math.round(buildMs), 'load ms': Math.round(loadMs), 'tick idle ms': idle.toFixed(3), 'tick 5 trips ms': busy.toFixed(3), 'message ms': message.toFixed(2), 'choose ambulance ms': choices[7].toFixed(1), 'send ambulance ms': Math.max(...calls).toFixed(1),
  });
}
console.table(rows);
