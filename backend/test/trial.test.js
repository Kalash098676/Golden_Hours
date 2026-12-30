import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSeedData } from '../src/core/seedData.js';
import { cityFromSeed } from '../src/core/story.js';
import { runTrial, TRAFFIC } from '../src/core/trial.js';
import { loadGraphWithPredictions, readDataFile } from '../src/loadGraph.js';

const graph = await loadGraphWithPredictions();
const city = cityFromSeed(buildSeedData(graph, (await readDataFile('hospitals.json')).hospitals, 42));
const waitingSpots = await readDataFile('waitingSpots.json');
const nodeId = [...graph.nodes.keys()][700];
const run = (changes) => runTrial(graph, city, waitingSpots, { nodeId, type: 'cardiac', traffic: 'usual', seed: 5, ...changes });

test('both ways handle the same patient, and the closest ambulance drives', () => {
  const trial = run();
  for (const way of [trial.usual, trial.planned]) {
    assert.equal(way.options.length, city.ambulances.length);
    const seconds = way.options.map((option) => option.seconds);
    assert.deepEqual(seconds, [...seconds].sort((a, b) => a - b));
    const [lat, lon] = way.track[0];
    assert.ok(Math.hypot(lat - way.options[0].position[0], lon - way.options[0].position[1]) < 0.0005, 'the trip starts where the closest one waits');
    assert.ok(way.responseSeconds >= seconds[0] - 1 && way.totalSeconds > way.responseSeconds);
    assert.equal(way.phases.at(-1).to, way.totalSeconds);
  }
  assert.ok(trial.search.astar <= trial.search.dijkstra && trial.search.dijkstra <= trial.search.places);
});

test('the same choice gives the same result, and heavier traffic takes longer', () => {
  assert.deepEqual(run(), run());
  const closest = Object.keys(TRAFFIC).map((traffic) => run({ traffic }).usual.options[0].seconds);
  assert.ok(closest[0] < closest[1] && closest[1] < closest[2], String(closest));
});

test('unknown traffic is refused', () => assert.throws(() => run({ traffic: 'constructor' }), /Unknown traffic/));
