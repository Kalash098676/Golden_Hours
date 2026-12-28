import assert from 'node:assert/strict';
import { test } from 'node:test';
import { binSavings } from '../scripts/histogram.js';
import { planRaces, summariseRaces } from '../src/core/experiment.js';
import { squareGraph } from './helpers.js';

const races = [-5, 0, 0.4, 10, 20, 30].map((savedSeconds) => ({ savedSeconds, normalSeconds: 100 }));

test('the summary counts helpful, neutral and harmful races', () => {
  const summary = summariseRaces(races);
  assert.deepEqual([summary.faster, summary.same, summary.slower], [3, 2, 1]);
  assert.equal(summary.meanSavedSeconds, 9.2);
  assert.equal(summary.meanSavedPercent, 9.2);
  assert.equal(summary.medianSavedSeconds, 5.2);
  assert.ok(summary.confidence95[0] < 9.2 && summary.confidence95[1] > 9.2);
});

test('the chart shows every race exactly once', () => {
  const bins = binSavings(races);
  assert.deepEqual(bins.map(({ count }) => count), [1, 2, 1, 1, 1]);
  assert.equal(bins[0].label, 'Slower');
});

test('the same seed plans the same races', () => {
  const plan = (seed) => planRaces(squareGraph(), { count: 20, seed });
  assert.deepEqual(plan(1), plan(1));
  assert.notDeepEqual(plan(1), plan(2));
});
