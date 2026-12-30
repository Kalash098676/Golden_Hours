import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createTrials } from '../src/demo/trials.js';

const read = (path) => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'));
const run = createTrials({
  graphData: read('backend/data/graph.json'), predictions: read('ml/output/predictions.json'),
  hospitals: read('backend/data/hospitals.json').hospitals, waitingSpots: read('backend/data/waitingSpots.json'),
});

test('a visitor can place a patient, or let the seed choose, and change only the traffic', () => {
  const here = run({ position: [12.9712, 77.644], traffic: 'usual', type: 'stroke', seed: 3 });
  assert.ok(Math.hypot(here.patient.position[0] - 12.9712, here.patient.position[1] - 77.644) < 0.001);
  const [usual, heavy] = ['usual', 'heavy'].map((traffic) => run({ traffic, type: 'other', seed: 8 }));
  assert.deepEqual(usual.patient, heavy.patient);
  assert.ok(heavy.usual.options[0].seconds > usual.usual.options[0].seconds);
});

test('a point far away from the roads is refused with the words that the page looks for', () => {
  assert.throws(() => run({ position: [13.2, 77.6], traffic: 'usual', type: 'other', seed: 1 }), /too far/);
});
