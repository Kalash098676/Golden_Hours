import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeAmbulance, describeChange } from '../src/labels.js';

test('an ambulance list says why an ambulance gets no calls', () => {
  const say = (ambulance) => describeAmbulance({ status: 'AVAILABLE', location: 'DEMO', free: false, ...ambulance });
  assert.equal(say({ duty: 'NEW', location: null }), 'Waiting for its driver');
  assert.equal(say({ duty: 'OFF' }), 'Off duty');
  assert.equal(say({ duty: 'ON', location: 'LOST' }), 'No location');
  assert.equal(say({ duty: 'ON', location: 'LOST', status: 'TO_HOSPITAL' }), 'To hospital, no location');
  assert.equal(say({ duty: 'ON', free: true }), 'Available');
  assert.equal(say({ duty: 'SIMULATED', free: true, etaSeconds: 5 }), 'Free, moving');
});

test('the severity log of a hospital names no one', () => {
  assert.equal(describeChange({ from: 2, to: 1, reason: 'bleeding', by: null }), 'Changed from serious to critical: heavy bleeding');
});
