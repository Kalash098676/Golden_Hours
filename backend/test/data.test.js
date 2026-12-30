// Checks the saved data files, the seed and the settings.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readConfig } from '../src/config.js';
import { createRng } from '../src/core/rng.js';
import { createGraph } from '../src/core/routing/graph.js';
import { largestConnectedPart } from '../src/core/routing/buildGraph.js';
import { buildSeedData } from '../src/core/seedData.js';
import { parseSettings } from '../src/http/routes/simulation.js';
import { requireNodeNear } from '../src/http/validate.js';
import { loadGraph, readDataFile } from '../src/loadGraph.js';
import { squareData } from './helpers.js';

const graph = await loadGraph();
const { hospitals } = await readDataFile('hospitals.json');

test('every place in the saved graph can reach every other', () => {
  assert.equal(largestConnectedPart([...graph.edges.values()]).size, graph.nodes.size);
});

test('the seed is repeatable and valid', () => {
  const data = buildSeedData(graph, hospitals, 42);
  assert.deepEqual(data, buildSeedData(graph, hospitals, 42));
  assert.notDeepEqual(data, buildSeedData(graph, hospitals, 43));
  assert.equal(data.ambulances.length, 6);
  assert.ok(data.ambulances.every((a) => graph.nodes.has(a.homeNodeId)));
  assert.ok(data.hospitals.every((h) => h.freeBeds >= 2 && h.freeBeds <= h.totalBeds));
});

test('random numbers are repeatable and in range', () => {
  const [a, b] = [createRng(7), createRng(7)];
  for (let i = 0; i < 1000; i++) {
    const value = a.next();
    assert.equal(value, b.next());
    assert.ok(value >= 0 && value < 1);
  }
});

test('a graph with a missing node or a repeated edge is rejected', () => {
  const missing = squareData();
  missing.edges[0].to = 'nowhere';
  assert.throws(() => createGraph(missing), /not in the graph/);
  const repeated = squareData();
  repeated.edges.push(repeated.edges[0]);
  assert.throws(() => createGraph(repeated), /twice/);
});

test('bad settings are explained', () => {
  assert.throws(() => readConfig({}), /MONGODB_URI[\s\S]*JWT_SECRET/);
  assert.throws(() => readConfig({ MONGODB_URI: 'mongodb://x', PORT: 'abc', SIM_SPEED: '3' }), /PORT[\s\S]*SIM_SPEED/);
  assert.equal(readConfig({ MONGODB_URI: 'mongodb://x', JWT_SECRET: 's'.repeat(32) }).port, 4000);
});

test('simulation settings are validated', () => {
  assert.deepEqual(parseSettings({ speed: 5 }), { paused: undefined, speed: 5, corridorEnabled: undefined, corridorThreshold: undefined, hour: undefined, dayType: undefined, autoMove: undefined });
  for (const bad of [undefined, null, [], {}, { speed: 3 }, { speed: '5' }, { paused: 1 }, { speed: 5, x: 1 }, { corridorThreshold: 5 }, { corridorEnabled: 1 }, { hour: 24 }, { dayType: 'monday' }, { autoMove: 1 }]) {
    assert.throws(() => parseSettings(bad), { status: 400 });
  }
});

test('clicked points snap to a road, and far or broken points are rejected', () => {
  assert.ok(graph.nodes.has(requireNodeNear(graph, [12.9784, 77.6408], 'position').id));
  assert.throws(() => requireNodeNear(graph, [13.5, 77.6], 'position'), { code: 'OUTSIDE_AREA' });
  for (const bad of [undefined, 'x', [1], [NaN, 2], ['1', '2'], [95, 0]]) {
    assert.throws(() => requireNodeNear(graph, bad, 'position'), { code: 'INVALID_INPUT' });
  }
});

test('on Render the server accepts outside connections, and elsewhere it does not', () => {
  const env = { MONGODB_URI: 'mongodb://x', JWT_SECRET: 's'.repeat(32), HOST: '127.0.0.1' };
  assert.equal(readConfig(env).host, '127.0.0.1');
  assert.equal(readConfig({ ...env, RENDER: 'true' }).host, '0.0.0.0');
  assert.deepEqual([readConfig(env).behindProxy, readConfig({ ...env, RENDER: 'true' }).behindProxy], [false, true]);
  assert.deepEqual(readConfig({ ...env, ALLOWED_ORIGINS: 'https://a.app/, https://b.app' }).allowedOrigins, ['https://a.app', 'https://b.app']);
});
