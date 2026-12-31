// What people read about the place of a real vehicle: how exact, how old, how fast. Nothing is decided with it.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startGps } from '../src/core/duty.js';
import { createWorld, moveByGps } from '../src/core/engine.js';
import { readTrackerMessage } from '../src/core/trackerReading.js';
import { stateMessage } from '../src/ws/messages.js';
import { visibleTo } from '../src/ws/visibility.js';
import { squareGraph } from './helpers.js';

const graph = squareGraph();
const { lat, lon } = graph.nodes.get('a');
const start = createWorld(graph, { ambulances: [{ id: 'a1', code: 'AMB-1', nodeId: 'a', duty: 'ON' }, { id: 'a2', code: 'AMB-2', nodeId: 'b' }] });
const quality = (changes) => ({ accuracy: 8.4, capturedAt: 1000, sequence: 1, ageSeconds: 0, heardAt: 50_000, speedKmh: 31.6, heading: 91.2, ...changes });
const view = (world, now) => stateMessage(graph, world, {}, now).payload.ambulances;

test('a real place comes with its age, a simulated one with nothing', () => {
  const { world } = startGps(graph, start, 'a1', [lat, lon], quality());
  assert.deepEqual(view(world, 53_000)[0].gps, { accuracy: 8, ageSeconds: 3, speedKmh: 32, heading: 91 });
  assert.equal('gps' in view(world, 53_000)[1], false);
  // A reading that is not used does not make the old place look newer.
  assert.equal(view(startGps(graph, start, 'a1', [lat, lon], quality({ source: 'PHONE' })).world, 53_000)[0].gps.source, 'PHONE');
  const bad = moveByGps(graph, world, 'a1', [lat, lon], quality({ accuracy: 900, sequence: 2, capturedAt: 9000, heardAt: 58_000 })).world;
  assert.equal(view(bad, 60_000)[0].gps.ageSeconds, 10);
  const older = startGps(graph, start, 'a1', [lat, lon], quality({ heardAt: undefined })).world;
  assert.equal(view(older, 53_000)[0].gps, null, 'an unknown age is not called new');
});

test('speed and direction of a tracker, only if they make sense', () => {
  const read = (position) => readTrackerMessage({ device: { uniqueId: 'FAKE-1' }, position: { latitude: lat, longitude: lon, fixTime: 5000, ...position } }, 6000).quality;
  const good = read({ speed: 10, course: 180 });
  assert.deepEqual([good.speedKmh, good.heading, good.heardAt], [18.52, 180, 5000]);
  const odd = read({ speed: -3, course: 999 });
  assert.deepEqual([odd.speedKmh, odd.heading], [null, null]);
});

test('requests to signals are only for staff of the whole service', () => {
  const message = { type: 'priority.updated', payload: { requests: [] } };
  assert.equal(visibleTo({ role: 'dispatcher' }, message), message);
  assert.equal(visibleTo({ role: 'driver', ambulanceId: 'a1' }, message), null);
  assert.equal(visibleTo({ role: 'dispatcher', hospitalId: 'h' }, message), null);
});
