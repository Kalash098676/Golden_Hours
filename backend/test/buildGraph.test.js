import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildGraph, drivingDirections, largestConnectedPart, parseSpeedKmh } from '../src/core/routing/buildGraph.js';

const bbox = { south: 0, west: 0, north: 1, east: 1 };
const node = (id, lat, lon, tags) => ({ type: 'node', id, lat, lon, tags });
const way = (id, nodes, tags = {}) => ({ type: 'way', id, nodes, tags: { highway: 'residential', ...tags } });

test('a two-way road becomes two edges and shape points are not nodes', () => {
  const graph = buildGraph([node(1, 0.1, 0.1), node(2, 0.1, 0.2), node(3, 0.1, 0.3), way(9, [1, 2, 3])], bbox);
  assert.deepEqual(graph.nodes.map((n) => n.id), ['1', '3']);
  assert.deepEqual(graph.edges.map((e) => [e.from, e.to]), [['1', '3'], ['3', '1']]);
  assert.equal(graph.edges[0].geometry.length, 3);
});

test('roads are split at shared junctions and at signals', () => {
  const graph = buildGraph([
    node(1, 0.1, 0.1), node(2, 0.1, 0.2), node(3, 0.1, 0.3, { highway: 'traffic_signals' }),
    node(4, 0.1, 0.4), node(5, 0.2, 0.2), way(8, [1, 2, 3, 4]), way(9, [2, 5]),
  ], bbox);
  assert.equal(graph.nodes.length, 5);
  assert.equal(graph.edges.length, 8);
  assert.equal(graph.nodes.find((n) => n.id === '3').signal, true);
});

test('a one-way dead end is removed because you could not drive back', () => {
  const graph = buildGraph([
    node(1, 0.1, 0.1), node(2, 0.1, 0.2), node(3, 0.1, 0.3),
    way(8, [1, 2]), way(9, [2, 3], { oneway: 'yes' }),
  ], bbox);
  assert.deepEqual(graph.nodes.map((n) => n.id), ['1', '2']);
});

test('points outside the area are cut off', () => {
  const graph = buildGraph([node(1, 0.1, 0.1), node(2, 0.1, 0.2), node(3, 0.1, 5), way(9, [1, 2, 3])], bbox);
  assert.deepEqual(graph.nodes.map((n) => n.id), ['1', '2']);
});

test('one-way tags', () => {
  assert.deepEqual(drivingDirections({}), { forward: true, backward: true });
  assert.deepEqual(drivingDirections({ oneway: 'yes' }), { forward: true, backward: false });
  assert.deepEqual(drivingDirections({ oneway: '-1' }), { forward: false, backward: true });
  assert.deepEqual(drivingDirections({ junction: 'roundabout' }), { forward: true, backward: false });
});

test('speed limits, with a default when missing or unreadable', () => {
  assert.equal(parseSpeedKmh('40', 'primary'), 40);
  assert.equal(parseSpeedKmh('30 mph', 'primary'), 48);
  assert.equal(parseSpeedKmh(undefined, 'primary_link'), 50);
  assert.equal(parseSpeedKmh('signals', 'residential'), 25);
});

test('the largest connected part ignores smaller islands', () => {
  const edge = (from, to) => ({ from, to });
  const part = largestConnectedPart([edge(1, 2), edge(2, 3), edge(3, 1), edge(3, 4), edge(8, 9), edge(9, 8)]);
  assert.deepEqual([...part].sort(), [1, 2, 3]);
});
