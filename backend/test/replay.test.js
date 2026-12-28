import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planRaces, runRace } from '../src/core/experiment.js';
import { recordRace } from '../src/core/replay.js';
import { buildSeedData } from '../src/core/seedData.js';
import { loadGraph, readDataFile } from '../src/loadGraph.js';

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
