import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRng } from '../src/core/rng.js';
import { comparePairs, correctForMany, signFlipTest, tLimit } from '../src/core/statistics.js';

test('the t limits match the printed tables', () => {
  for (const [degrees, limit] of [[9, 2.262], [19, 2.093], [29, 2.045], [99, 1.984]]) assert.ok(Math.abs(tLimit(degrees) - limit) < 0.002);
});

test('the sign test matches the exact answer for a small case', () => {
  // Only 2 of the 32 ways to choose the signs give a sum as large as this.
  assert.ok(Math.abs(signFlipTest([1, 2, 3, 4, 5]) - 2 / 32) < 0.01);
  assert.equal(signFlipTest([0, 0, 0]), 1);
});

test('equal methods look different in about 5 of 100 studies, not more', () => {
  const rng = createRng(5);
  let found = 0;
  let missed = 0;
  for (let study = 0; study < 200; study++) {
    const values = Array.from({ length: 12 }, () => rng.next() + rng.next() + rng.next() - 1.5);
    if (signFlipTest(values, study) < 0.05) found += 1;
    const { confidence95: [low, high] } = comparePairs(values.map((value) => value * 100));
    if (low > 0 || high < 0) missed += 1;
  }
  assert.ok(found <= 20 && missed <= 20, `${found} and ${missed} of 200`);
});

test('Holm: the smallest p-value is corrected most, and the order stays', () => {
  const rounded = correctForMany([0.01, 0.04, 0.03, 0.005]).map((p) => Number(p.toFixed(3)));
  assert.deepEqual(rounded, [0.03, 0.06, 0.06, 0.02]);
  assert.deepEqual(correctForMany([0.9, 0.8]), [1, 1]);
});
