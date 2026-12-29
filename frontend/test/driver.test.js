import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CRITICAL_REASONS as SERVER_REASONS } from '../../backend/src/core/condition.js';
import { CRITICAL_REASONS, TEXTS } from '../src/driverText.js';
import { describeAssessment } from '../src/labels.js';

/** "reasons.bleeding" and so on, for every text of a language. */
const keysOf = (texts, before = '') => Object.entries(texts).flatMap(([key, value]) => (
  typeof value === 'object' ? keysOf(value, `${before}${key}.`) : [`${before}${key}`]
)).sort();

test('every driver text exists in all three languages', () => {
  for (const language of ['hi', 'kn']) {
    // English also has statuses that drivers never see, but nothing may be missing here.
    assert.deepEqual(keysOf(TEXTS[language]), keysOf(TEXTS.en), language);
  }
});

test('the driver can choose exactly the reasons that the server accepts', () => {
  assert.deepEqual(CRITICAL_REASONS, SERVER_REASONS);
});

test('the dispatcher reads what the driver decided', () => {
  const by = 'driver1';
  assert.equal(describeAssessment({ from: 2, to: 1, reason: 'bleeding', by }), 'Changed from serious to critical by driver1: heavy bleeding');
  assert.equal(describeAssessment({ from: 2, to: 2, reason: null, by }), 'Serious confirmed by driver1');
  assert.equal(describeAssessment({ from: null, to: 3, reason: null, by }), 'Found on the way, normal by driver1');
});
