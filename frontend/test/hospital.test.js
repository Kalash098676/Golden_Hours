import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createChime, criticalIds, updateAlerts } from '../src/criticalAlert.js';
import { describeAmbulance, describeChange, describeCritical, describeLogin } from '../src/labels.js';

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

test('only a new critical patient makes an alert, until it is seen or over', () => {
  assert.deepEqual(criticalIds([{ id: 'a', severity: 1 }, { id: 'b', severity: 2 }]), ['a']);
  assert.deepEqual(updateAlerts(null, [], ['a']), { alerts: [], isNew: false }, 'was there when the page was opened');
  assert.deepEqual(updateAlerts(['a'], [], ['a', 'b']), { alerts: ['b'], isNew: true });
  assert.deepEqual(updateAlerts(['a', 'b'], ['b'], ['a', 'b']), { alerts: ['b'], isNew: false }, 'stays, without another sound');
  assert.deepEqual(updateAlerts(['a', 'b'], [], ['a', 'b']), { alerts: [], isNew: false }, 'was seen');
  assert.deepEqual(updateAlerts(['b'], ['b'], []), { alerts: [], isNew: false }, 'arrived, or is not critical any more');
  assert.deepEqual(updateAlerts([], [], ['b']), { alerts: ['b'], isNew: true }, 'critical again');
});

test('the sound works only where the browser has one', () => {
  assert.equal(createChime(undefined), null);
  let tones = 0;
  const node = { frequency: {}, gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: (next) => next, start() { tones += 1; }, stop() {} };
  createChime(class { currentTime = 0; resume() {} createOscillator() { return node; } createGain() { return node; } }).play();
  assert.equal(tones, 2);
});

test('the copied login has everything a driver needs', () => {
  assert.equal(
    describeLogin({ username: 'amb1-1', password: 'example', address: 'https://example.test/#/login' }),
    'GoldenHour login\nUsername: amb1-1\nPassword: example\nLog in at: https://example.test/#/login',
  );
});

test('the count of critical choices is a plain number of patients', () => {
  assert.equal(describeCritical({ critical: 0, assessed: 0 }, 30), 'No patients assessed in the last 30 days');
  assert.equal(describeCritical({ critical: 1, assessed: 1 }, 30), 'Chose critical for 1 of 1 assessed patient in the last 30 days');
  assert.equal(describeCritical({ critical: 3, assessed: 12 }, 30), 'Chose critical for 3 of 12 assessed patients in the last 30 days');
});
