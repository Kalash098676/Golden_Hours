import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { planRaces, raceResults, runRace } from '../src/core/experiment.js';
import { planPatients } from '../src/core/placementStudy.js';
import { recordRace, roundPosition } from '../src/core/replay.js';
import { buildSeedData } from '../src/core/seedData.js';
import { cityFromSeed } from '../src/core/story.js';
import { loadGraph, loadGraphWithPredictions, readDataFile } from '../src/loadGraph.js';

test('a recorded race matches the same race without recording', async () => {
  const graph = await loadGraph();
  const { ambulances, hospitals } = buildSeedData(graph, (await readDataFile('hospitals.json')).hospitals, 42);
  const [plan] = planRaces(graph, { count: 1, seed: 2026 });
  const input = {
    ...plan,
    ambulances: ambulances.map(({ code, homeNodeId }) => ({ id: code, code, nodeId: homeNodeId })),
    hospitals: hospitals.map((hospital) => ({ ...hospital, id: hospital.name, freeBeds: hospital.totalBeds })),
  };
  const result = runRace(graph, input);
  const replay = recordRace(graph, input);

  for (const side of ['normal', 'corridor']) {
    const { track, phases, lights, totalSeconds, secondsAtRed } = replay[side];
    assert.ok(Math.abs(totalSeconds - result[`${side}Seconds`]) < 0.06);
    assert.ok(Math.abs(track.length - totalSeconds) <= 1, 'one position per second');
    assert.ok(phases.every(({ from }, i) => from === (phases[i - 1]?.to ?? 0)), 'phases leave no gap');
    const red = phases.filter(({ kind }) => kind === 'RED').reduce((sum, { from, to }) => sum + to - from, 0);
    assert.ok(Math.abs(red - secondsAtRed) < 0.5, 'waiting time adds up');
    assert.ok(lights.length > 0);
  }
});

test('the four trips on the home page are still what the engine does', async () => {
  const graph = await loadGraphWithPredictions();
  const read = async (path) => JSON.parse(await readFile(new URL(`../../${path}`, import.meta.url)));
  const [study, scenarios] = await Promise.all([read('docs/placement.json'), read('frontend/src/data/scenarios.json')]);
  const city = cityFromSeed(buildSeedData(graph, (await readDataFile('hospitals.json')).hospitals, 42));
  const { testing } = planPatients(graph, { planning: study.planningPatients, testing: study.testPatients, seed: study.seed });
  const place = (nodeId) => roundPosition([graph.nodes.get(nodeId).lat, graph.nodes.get(nodeId).lon]).join();
  const patient = testing.find(({ nodeId }) => place(nodeId) === scenarios.patient.position.join());

  const run = (nodeIds) => raceResults(graph, {
    ...patient, hospitals: city.hospitals, ambulances: city.ambulances.map((ambulance, i) => ({ ...ambulance, nodeId: nodeIds[i] })),
  });
  const now = run(city.ambulances.map(({ nodeId }) => nodeId));
  const planned = run(study.plannedSpots.map(({ nodeId }) => nodeId));
  const trips = { current: now.normal, corridorOnly: now.corridor, placementOnly: planned.normal, both: planned.corridor };
  for (const [name, { totalSeconds }] of Object.entries(trips)) assert.equal(scenarios.cases[name].totalSeconds, totalSeconds, name);
});
