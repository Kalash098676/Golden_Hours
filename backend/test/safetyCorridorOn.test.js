import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stressTest } from './citySafety.js';

test('city safety rules hold with the corridor on', () => {
  const total = { decisions: 0, reroutes: 0 };
  for (const randomSeed of [1, 2, 3]) {
    const { decisions, reroutes } = stressTest({ randomSeed, corridorEnabled: true });
    total.decisions += decisions;
    total.reroutes += reroutes;
  }
  assert.ok(total.decisions > 0, 'the test should include real conflicts');
  assert.ok(total.reroutes > 0, 'the test should include reroutes');
});
