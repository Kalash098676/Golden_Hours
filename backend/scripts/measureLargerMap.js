// How fast is the engine on a larger road map? Needs no database and saves nothing.
// The larger map is made up: copies of our map side by side, joined at their edges. It says how the speed
// grows with the size, and nothing about real roads. Run: node scripts/measureLargerMap.js [copies per side]

import { createEmergency, createWorld, moveByGps, tick } from '../src/core/engine.js';
import { confirmAmbulance, setDuty, startGps } from '../src/core/duty.js';
import { findNearestNode } from '../src/core/routing/graph.js';
import { createGraph } from '../src/core/routing/graph.js';
import { serviceAreaOf } from '../src/core/routing/nearby.js';
import { readDataFile } from '../src/loadGraph.js';

const AMBULANCES = 20;

function copies(data, side, [south, west, north, east]) {
  const [nodes, edges] = [[], []];
  const [height, width] = [north - south, east - west];
  for (let row = 0; row < side; row++) {
    for (let column = 0; column < side; column++) {
      const name = (id) => `${id}@${row}.${column}`;
      const move = ([lat, lon]) => [lat + row * height, lon + column * width];
      for (const node of data.nodes) {
        const [lat, lon] = move([node.lat, node.lon]);
        nodes.push({ ...node, id: name(node.id), lat, lon, signal: false });
      }
      for (const edge of data.edges) edges.push({ ...edge, id: name(edge.id), from: name(edge.from), to: name(edge.to), geometry: edge.geometry.map(move) });
    }
  }
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const outer = (key, pick) => data.nodes.reduce((best, node) => (pick(node[key], best[key]) ? node : best)).id;
  const [bottom, top] = [outer('lat', (a, b) => a < b), outer('lat', (a, b) => a > b)];
  const [left, right] = [outer('lon', (a, b) => a < b), outer('lon', (a, b) => a > b)];
  const join = (from, to) => {
    const [a, b] = [byId.get(from), byId.get(to)];
    if (!a || !b) return;
    for (const [start, end] of [[a, b], [b, a]]) {
      edges.push({ id: `${start.id}>${end.id}`, from: start.id, to: end.id, length: 1, speedKmh: 40, roadType: 'primary', name: '', geometry: [[start.lat, start.lon], [end.lat, end.lon]] });
    }
  };
  for (let row = 0; row < side; row++) {
    for (let column = 0; column < side; column++) {
      join(`${top}@${row}.${column}`, `${bottom}@${row + 1}.${column}`);
      join(`${right}@${row}.${column}`, `${left}@${row}.${column + 1}`);
    }
  }
  return { nodes, edges };
}

function time(name, count, action) {
  const times = Array.from({ length: count }, (_, i) => {
    const start = performance.now();
    action(i);
    return performance.now() - start;
  }).sort((a, b) => a - b);
  console.log(`  ${name.padEnd(34)} median ${times[Math.floor(count / 2)].toFixed(2).padStart(8)} ms   slowest ${times.at(-1).toFixed(2).padStart(8)} ms`);
}

const data = await readDataFile('graph.json');
const area = serviceAreaOf(createGraph(data));
const sides = process.argv[2] ? [Number(process.argv[2])] : [1, 3, 6];
for (const side of sides) {
  const graph = createGraph(copies(data, side, area));
  const nodes = [...graph.nodes.values()];
  const place = (i) => { const { lat, lon } = nodes[(i * 7919) % nodes.length]; return [lat, lon]; };
  let world = createWorld(graph, {
    ambulances: Array.from({ length: AMBULANCES }, (_, i) => ({ id: `a${i}`, code: `A${i}`, nodeId: nodes[0].id })),
    hospitals: [{ id: 'h', name: 'H', nodeId: nodes[5].id, specialties: ['general'], totalBeds: 500, freeBeds: 500 }],
  });
  for (let i = 0; i < AMBULANCES; i++) {
    world = confirmAmbulance(world, `a${i}`).world;
    world = setDuty(startGps(graph, world, `a${i}`, place(i)).world, `a${i}`, true).world;
  }
  console.log(`\n${side * side} ${side === 1 ? 'copy (our map)' : 'copies (made up)'}: ${nodes.length} crossings, ${graph.edges.size} roads`);
  time('nearest crossing', 50, (i) => findNearestNode(graph, place(i + 100)));
  time('new call, ambulance and hospital', 10, (i) => {
    world = createEmergency(graph, world, { id: `c${i}`, type: 'other', severity: 2, nodeId: nodes[(i * 5651) % nodes.length].id }).world;
    ({ world } = tick(graph, world));
  });
  time('one tick, 10 trips', 20, () => { ({ world } = tick(graph, world)); });
  time('phone far from its route', 20, (i) => { ({ world } = moveByGps(graph, world, `a${i % AMBULANCES}`, place(i + 300))); });
}
