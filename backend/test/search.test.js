import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRng } from '../src/core/rng.js';
import { createGraph } from '../src/core/routing/graph.js';
import { astar, dijkstra, freeFlowSeconds, secondsFrom, secondsTo } from '../src/core/routing/search.js';
import { loadGraph } from '../src/loadGraph.js';
import { makeEdge, squareData, squareGraph } from './helpers.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not close to ${b}`);
const city = await loadGraph();
const cityNodes = [...city.nodes.keys()];

test('one-way roads are respected', () => {
  const graph = squareGraph();
  assert.deepEqual(dijkstra(graph, 'a', 'd').edgeIds, ['ab', 'bc', 'cd']);
  assert.deepEqual(astar(graph, 'a', 'd').edgeIds, ['ab', 'bc', 'cd']);
});

test('the fastest route wins, not the shortest', () => {
  const data = squareData();
  data.edges.push(makeEdge('a', 'd', 5)); // direct, but very slow
  assert.deepEqual(dijkstra(createGraph(data), 'a', 'd').edgeIds, ['ab', 'bc', 'cd']);
});

test('same start and goal, unreachable goal, unknown node', () => {
  const data = squareData();
  data.edges = [makeEdge('a', 'b')];
  const graph = createGraph(data);
  assert.deepEqual(astar(graph, 'a', 'a'), { edgeIds: [], meters: 0, seconds: 0, nodesVisited: 1 });
  assert.equal(dijkstra(graph, 'b', 'a'), null);
  assert.throws(() => astar(graph, 'a', 'zz'), /Unknown node/);
});

test('on 200 random city trips A* is as fast as Dijkstra and visits no more nodes', () => {
  const rng = createRng(3);
  let plainVisited = 0;
  let guidedVisited = 0;
  for (let i = 0; i < 200; i++) {
    const [from, to] = [rng.pick(cityNodes), rng.pick(cityNodes)];
    const plain = dijkstra(city, from, to);
    const guided = astar(city, from, to);
    near(plain.seconds, guided.seconds);
    near(guided.seconds, guided.edgeIds.reduce((sum, id) => sum + freeFlowSeconds(city.edges.get(id)), 0));
    let at = from;
    for (const id of guided.edgeIds) {
      assert.equal(city.edges.get(id).from, at); // the route has no gaps
      at = city.edges.get(id).to;
    }
    assert.equal(at, to);
    plainVisited += plain.nodesVisited;
    guidedVisited += guided.nodesVisited;
  }
  assert.ok(guidedVisited < plainVisited);
});

test('the heuristic never overestimates', () => {
  // If it did, some edge would be faster than a straight line at top speed.
  for (const edge of city.edges.values()) {
    assert.ok(freeFlowSeconds(edge) >= edge.length / city.maxSpeedMps - 1e-9);
  }
});

test('one-to-all searches match single routes in both directions', () => {
  const rng = createRng(4);
  const place = rng.pick(cityNodes);
  const from = secondsFrom(city, place);
  const to = secondsTo(city, place);
  assert.equal(from.size, city.nodes.size);
  for (let i = 0; i < 20; i++) {
    const other = rng.pick(cityNodes);
    near(from.get(other), dijkstra(city, place, other).seconds);
    near(to.get(other), dijkstra(city, other, place).seconds);
  }
});
