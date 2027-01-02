import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeTurnRules } from '../src/turnRules.js';

test('an admin reads which turn rules the map does not know', () => {
  const none = { used: 0, exempt: 0, viaWay: 0, timed: 0, other: 0, incomplete: 0, cutOff: 0 };
  assert.equal(describeTurnRules(null), '', 'a map from before');
  assert.equal(describeTurnRules(none), ' No turn rules in OpenStreetMap.');
  assert.equal(describeTurnRules({ ...none, used: 3 }), ' Turn rules used: 3.');
  assert.equal(describeTurnRules({ ...none, used: 23, viaWay: 29, incomplete: 4 }), ' Turn rules used: 23. Not used: 33, 29 of them over several roads.');
});
