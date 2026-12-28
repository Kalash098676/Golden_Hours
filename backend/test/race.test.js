import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRace, isRaceFinished, stepRace } from '../src/core/race.js';
import { createRng } from '../src/core/rng.js';
import { findNearestNode } from '../src/core/routing/graph.js';
import { buildSeedData } from '../src/core/seedData.js';
import { addCongestion, createWorld } from '../src/core/engine.js';
import { loadGraph, readDataFile } from '../src/loadGraph.js';

// Predictions that change every hour, to prove that a race ignores the change.
const hourly = Array.from({ length: 24 }, (_, hour) => 1 + (hour % 5) * 0.4);
const plain = await loadGraph();
const city = await loadGraph(new Map([...plain.edges.keys()].map((id) => [id, { weekday: hourly, weekend: hourly }])));
const seedData = buildSeedData(city, (await readDataFile('hospitals.json')).hospitals, 42);
// In the south-east: far enough away that the trip crosses several signals.
const nodeId = findNearestNode(city, [12.9672, 77.648]).node.id;
const base = {
  type: 'cardiac', severity: 1,
  ambulances: seedData.ambulances.map(({ code, homeNodeId }) => ({ id: code, code, nodeId: homeNodeId })),
  hospitals: seedData.hospitals.map((hospital) => ({ ...hospital, id: hospital.name })),
  clock: { dayType: 'weekday', startSeconds: 9 * 3600 - 60 }, // one minute before the hour changes
};
const run = (input) => {
  let race = createRace(city, input);
  while (!isRaceFinished(race)) race = stepRace(city, race);
  return race.results;
};

test('only the signals differ: same ambulance, hospital and roads', () => {
  const rng = createRng(6);
  const nodes = [...city.nodes.keys()];
  let totalSaved = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const { normal, corridor } = run({ ...base, seed, nodeId: rng.pick(nodes) });
    assert.deepEqual(corridor.edgeIds, normal.edgeIds);
    assert.equal(corridor.ambulanceId, normal.ambulanceId);
    assert.equal(corridor.hospitalName, normal.hospitalName);
    // All of the time saved must come from waiting less at red lights.
    const saved = normal.totalSeconds - corridor.totalSeconds;
    assert.ok(Math.abs(saved - (normal.secondsAtRed - corridor.secondsAtRed)) < 3, `saved ${saved}`);
    totalSaved += saved;
  }
  assert.ok(totalSaved > 0);
});

test('the same seed repeats a race exactly, and another seed changes the signals', () => {
  const first = run({ ...base, seed: 5, nodeId });
  assert.deepEqual(run({ ...base, seed: 5, nodeId }), first);
  const others = [6, 7, 8, 9].map((seed) => run({ ...base, seed, nodeId }).normal.secondsAtRed);
  assert.ok(others.some((seconds) => seconds !== first.normal.secondsAtRed));
});

test('congestion lasts for the whole race on both sides', () => {
  const patient = city.nodes.get(nodeId); // the jam surrounds the patient, so every route enters it
  const { congestion } = addCongestion(city, createWorld(city, { ambulances: [] }), {
    id: 'c', position: [patient.lat, patient.lon], radiusMeters: 500, multiplier: 3, durationSeconds: 1,
  }).world;
  const { normal, corridor } = run({ ...base, seed: 5, nodeId, congestion });
  assert.deepEqual(corridor.edgeIds, normal.edgeIds);
  assert.ok(corridor.totalSeconds > run({ ...base, seed: 5, nodeId }).corridor.totalSeconds);
});
