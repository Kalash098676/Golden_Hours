// The simulation, the demo and the published results must stay exactly as they are while the
// rules for real ambulances change. If this fails, a change has reached the simulation too.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { addCongestion, createEmergency, createWorld, tick } from '../src/core/engine.js';
import { planRaces, runRace } from '../src/core/experiment.js';
import { buildSeedData } from '../src/core/seedData.js';
import { cityFromSeed } from '../src/core/story.js';
import { loadGraphWithPredictions, readDataFile } from '../src/loadGraph.js';

const graph = await loadGraphWithPredictions();
const seed = buildSeedData(graph, (await readDataFile('hospitals.json')).hospitals, 42);

test('published races come out the same again', async () => {
  const { experimentSeed, races } = JSON.parse(await readFile(new URL('../../docs/experiment.json', import.meta.url), 'utf8'));
  const city = {
    ambulances: seed.ambulances.map(({ code, homeNodeId }) => ({ id: code, code, nodeId: homeNodeId })),
    hospitals: seed.hospitals.map((hospital) => ({ ...hospital, id: hospital.name, freeBeds: hospital.totalBeds })),
  };
  const plans = planRaces(graph, { count: races.length, seed: experimentSeed });
  for (const i of [0, 33, 66, 99]) {
    assert.deepEqual(JSON.parse(JSON.stringify(runRace(graph, { ...city, ...plans[i] }))), races[i], `race ${i}`);
  }
});

// id, ambulance, assigned, at the patient, left, at the hospital, seconds at red, changes of route
const EXPECTED = [
  'c0 AMB-3 0.1 68.9 248.9 527.6 0 0',
  'c1 AMB-1 60.1 255.5 435.5 661.2 7.4 0',
  'c2 AMB-5 120.1 301.8 481.8 595.1 0 0',
  'c3 AMB-6 180.1 278.2 458.2 624 0 0',
  'c4 AMB-2 240.1 414.4 594.4 825.4 0 0',
  'c5 AMB-4 300.1 497.4 677.4 808.8 0 0',
  'c6 AMB-3 527.6 730.3   0 0',
  'c9 AMB-5 595.1    0 0',
  'c7 AMB-6 624 780.9   0 0',
  'c8 AMB-1 661.2    0 0',
];

test('a fixed city has the same trips again', () => {
  let world = createWorld(graph, cityFromSeed(seed));
  const nodes = [...graph.nodes.values()];
  const types = ['cardiac', 'accident', 'other', 'stroke'];
  const trips = new Map();
  for (let i = 0; i < 9000; i++) { // 15 minutes
    if (i % 600 === 0 && i < 6000) {
      const n = i / 600;
      ({ world } = createEmergency(graph, world, { id: `c${n}`, type: types[n % 4], severity: (n % 3) + 1, nodeId: nodes[(n * 97) % nodes.length].id }));
    }
    if (i === 1500) ({ world } = addCongestion(graph, world, { id: 'jam', position: [nodes[300].lat, nodes[300].lon], radiusMeters: 300, multiplier: 5, durationSeconds: 400 }));
    const result = tick(graph, world);
    world = result.world;
    for (const { emergency } of result.events) if (emergency) trips.set(emergency.id, emergency);
  }
  const lines = [...trips.values()].map(({ id, ambulanceId, times, secondsAtRed, reroutes }) => (
    [id, ambulanceId, times.assigned, times.atPatient, times.leftScene, times.atHospital, secondsAtRed, reroutes.length].join(' ')
  ));
  assert.deepEqual(lines, EXPECTED);
});
