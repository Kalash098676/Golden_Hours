import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatDuration, formatSeconds, formatSimTime } from '../src/labels.js';

test('times are written for people', () => {
  assert.equal(formatDuration(75), '1:15');
  assert.deepEqual([1, 48.2, 59.6, 75].map(formatSeconds), ['1 second', '48 seconds', '1:00 minutes', '1:15 minutes']);
  assert.equal(formatSimTime(3675), '01:01:15');
});
