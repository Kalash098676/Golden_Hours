import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bearingDegrees, distanceMeters } from '../src/core/geo.js';
import { advanceAlongRoute, locateOnEdge } from '../src/core/movement.js';
import { LOOP, squareGraph } from './helpers.js';

const graph = squareGraph();
const start = { edgeIds: LOOP, edgeIndex: 0, offset: 0 };
const near = (actual, expected, tolerance = 1e-6) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not close to ${expected}`);

test('distance and bearing', () => {
  near(distanceMeters([0, 0], [0, 1]), 111195, 1);
  near(bearingDegrees([0, 0], [1, 0]), 0);
  near(bearingDegrees([0, 0], [0, 1]), 90);
});

test('moves speed x time along an edge', () => {
  near(advanceAlongRoute(graph, start, 2).route.offset, 20);
});

test('leftover time carries into the next edge', () => {
  const { route } = advanceAlongRoute(graph, start, 12);
  assert.equal(route.edgeIndex, 1);
  near(route.offset, 120 - graph.edges.get('ab').length);
});

test('one big step equals many small steps', () => {
  let route = start;
  for (let i = 0; i < 300; i++) route = advanceAlongRoute(graph, route, 0.1).route;
  const big = advanceAlongRoute(graph, start, 30).route;
  assert.equal(route.edgeIndex, big.edgeIndex);
  near(route.offset, big.offset);
});

test('stops at the end and reports unused time', () => {
  const result = advanceAlongRoute(graph, start, 1000);
  assert.equal(result.arrived, true);
  near(result.route.offset, graph.edges.get('da').length);
  assert.ok(result.leftoverSeconds > 900);
});

test('position is interpolated along the edge', () => {
  const edge = graph.edges.get('ab');
  const { position, heading } = locateOnEdge(edge, edge.length / 2);
  near(position[1], 0.0005);
  near(heading, 90);
});
