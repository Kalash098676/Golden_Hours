import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { checkPredictions } from '../src/checkPredictions.js';
import { addCongestion, createEmergency, createWorld, removeCongestion, tick, updateClock } from '../src/core/engine.js';
import { createRng } from '../src/core/rng.js';
import { createGraph } from '../src/core/routing/graph.js';
import { findBetterRoute, isWorthChanging } from '../src/core/routing/reroute.js';
import { astar, dijkstra, freeFlowSeconds } from '../src/core/routing/search.js';
import { hourOfDay, travelTimesNow } from '../src/core/traffic/travelTimes.js';
import { loadGraph } from '../src/loadGraph.js';
import { squareData } from './helpers.js';

const predictions = JSON.parse(await readFile(new URL('../../ml/output/predictions.json', import.meta.url), 'utf8'));
const city = await loadGraph(new Map(predictions.segments.map(({ edgeId, ...hours }) => [edgeId, hours])));
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not close to ${b}`);
const hours = (value) => Array(24).fill(value);

test('the exported predictions fit the graph, and broken files are rejected', () => {
  checkPredictions(city, predictions);
  const [first, ...rest] = predictions.segments;
  const broken = (segments) => () => checkPredictions(city, { ...predictions, segments });
  assert.throws(broken(rest), /cover/);
  assert.throws(broken([{ ...first, weekday: [1] }, ...rest]), /24 positive/);
  assert.throws(broken([{ ...first, edgeId: 'x' }, ...rest]), /not in graph/);
});

test('travel time uses the hour, the day type and congestion', () => {
  const weekday = hours(1);
  weekday[9] = 2;
  const graph = createGraph(squareData(), new Map([['ab', { weekday, weekend: hours(1.5) }]]));
  const edge = graph.edges.get('ab');
  const free = freeFlowSeconds(edge);
  let world = createWorld(graph, { ambulances: [] });
  near(travelTimesNow(graph, world)(edge), free * 2); // starts on a weekday at 09:00
  near(travelTimesNow(graph, world)(graph.edges.get('bc')), free); // no prediction: free flow
  world = updateClock(world, { hour: 12 }).world;
  near(travelTimesNow(graph, world)(edge), free);
  world = updateClock(world, { dayType: 'weekend' }).world;
  assert.equal(hourOfDay(world), 12);
  near(travelTimesNow(graph, world)(edge), free * 1.5);
  world = addCongestion(graph, world, { id: 'c', position: [0, 0], radiusMeters: 20, multiplier: 3, durationSeconds: 1 }).world;
  near(travelTimesNow(graph, world)(edge), free * 4.5);
  world = removeCongestion(world, 'c').world;
  near(travelTimesNow(graph, world)(edge), free * 1.5);
});

test('the clock keeps running past midnight', () => {
  const graph = createGraph(squareData());
  let world = { ...createWorld(graph, { ambulances: [] }), simTime: 200_000 };
  world = updateClock(world, { hour: 23 }).world;
  assert.equal(hourOfDay(world), 23);
  assert.equal(hourOfDay({ ...world, simTime: world.simTime + 3600 }), 0);
});

test('congestion ends by itself and is announced', () => {
  const graph = createGraph(squareData());
  let world = createWorld(graph, { ambulances: [] });
  world = addCongestion(graph, world, { id: 'c', position: [0, 0], radiusMeters: 20, multiplier: 3, durationSeconds: 1 }).world;
  const events = [];
  for (let i = 0; i < 12; i++) {
    const result = tick(graph, world);
    world = result.world;
    events.push(...result.events);
  }
  assert.deepEqual(events, [{ type: 'TRAFFIC_UPDATED', congestion: [] }]);
});

test('a prediction faster than possible is limited to the top speed', () => {
  const graph = createGraph(squareData(), new Map([['ab', { weekday: hours(0.1), weekend: hours(1) }]]));
  const edge = graph.edges.get('ab');
  near(travelTimesNow(graph, createWorld(graph, { ambulances: [] }))(edge), edge.length / graph.maxSpeedMps);
});

test('A* still matches Dijkstra in rush-hour traffic with congestion', () => {
  let world = updateClock(createWorld(city, { ambulances: [] }), { hour: 18 }).world;
  world = addCongestion(city, world, { id: 'c', position: [12.9784, 77.6408], radiusMeters: 400, multiplier: 4, durationSeconds: 600 }).world;
  const cost = travelTimesNow(city, world);
  const rng = createRng(5);
  const nodes = [...city.nodes.keys()];
  for (let i = 0; i < 100; i++) {
    const [from, to] = [rng.pick(nodes), rng.pick(nodes)];
    near(astar(city, from, to, cost).seconds, dijkstra(city, from, to, cost).seconds);
  }
});

test('a new route must save over 20 seconds AND over 10%', () => {
  assert.equal(isWorthChanging(100, 75), true);
  assert.equal(isWorthChanging(100, 85), false); // 15%, but only 15 s
  assert.equal(isWorthChanging(600, 565), false); // 35 s, but under 6%
  assert.equal(isWorthChanging(200, 180), false); // exactly on both limits
  assert.equal(isWorthChanging(100, 120), false);
});

// Finds a long city trip and blocks its middle.
function tripWithJam() {
  const rng = createRng(8);
  const nodes = [...city.nodes.keys()];
  let world = createWorld(city, { ambulances: [] });
  const cost = travelTimesNow(city, world);
  let from;
  let to;
  let path;
  do {
    [from, to] = [rng.pick(nodes), rng.pick(nodes)];
    path = astar(city, from, to, cost);
  } while (path.meters < 2500);
  const middle = city.edges.get(path.edgeIds[Math.floor(path.edgeIds.length / 2)]).geometry[0];
  const jam = { id: 'jam', position: middle, radiusMeters: 150, multiplier: 10, durationSeconds: 3600 };
  return { from, to, path, jam };
}

test('rerouting keeps the current road and then avoids the jam', () => {
  const { path, jam } = tripWithJam();
  const world = addCongestion(city, createWorld(city, { ambulances: [] }), jam).world;
  const cost = travelTimesNow(city, world);
  const route = { edgeIds: path.edgeIds, edgeIndex: 1, offset: 1 };
  const better = findBetterRoute(city, route, cost);
  assert.equal(better.route.edgeIds[0], path.edgeIds[1]);
  assert.equal(better.route.offset, 1);
  assert.equal(findBetterRoute(city, better.route, cost), null); // does not flip back
  assert.equal(findBetterRoute(city, { ...route, edgeIndex: path.edgeIds.length - 1 }, cost), null);
});

test('an ambulance reroutes around a jam once and arrives', () => {
  const { from, to, jam } = tripWithJam();
  let world = createWorld(city, { ambulances: [{ id: 'a', code: 'A', nodeId: from }] });
  world = createEmergency(city, world, { id: 'e', type: 'other', severity: 1, nodeId: to }).world;
  let arrived = null;
  for (let i = 0; i < 20_000 && !arrived; i++) {
    if (i === 100) world = addCongestion(city, world, jam).world;
    const result = tick(city, world);
    world = result.world;
    arrived = result.events.find((e) => e.emergency?.status === 'ON_SCENE')?.emergency;
  }
  assert.equal(arrived.reroutes.length, 1);
  assert.ok(arrived.reroutes[0].savedSeconds > 20);
  assert.equal(world.ambulances[0].nodeId, to);
});
