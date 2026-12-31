import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeTracker } from '../src/trackerText.js';

const now = 1_000_000_000;
const tracker = { goodAt: now - 8000, seenAt: now, parked: false, ignored: null };

test('an admin sees how old the last place is and why newer ones are not used', () => {
  assert.equal(describeTracker(tracker, now), 'last place 8 s ago');
  assert.equal(describeTracker({ ...tracker, goodAt: now - 540_000, parked: true }, now), 'last place 9 min ago, engine off');
  assert.equal(describeTracker({ ...tracker, goodAt: null, ignored: 'NO_FIX' }, now), 'no usable place yet (no GPS signal)');
  assert.equal(describeTracker({ ...tracker, seenAt: null, goodAt: null }, now), 'nothing received since the server started');
});
