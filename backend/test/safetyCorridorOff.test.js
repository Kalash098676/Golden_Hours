import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stressTest } from './citySafety.js';

test('city safety rules hold with the corridor off', () => {
  const total = { decisions: 0, reroutes: 0 };
  for (const randomSeed of [1, 2, 3]) {
    const { decisions, reroutes } = stressTest({ randomSeed, corridorEnabled: false });
    total.decisions += decisions;
    total.reroutes += reroutes;
  }
  assert.equal(total.decisions, 0);
  assert.ok(total.reroutes > 0, 'the test should include reroutes');
});
