// The view of a whole trip: signals ahead with their light, and the way from the patient to the hospital.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { graphFrom } from '../src/areas/osm.js';
import { boxAround } from '../src/areas/geometry.js';
import { createEmergency, createWorld, tick } from '../src/core/engine.js';
import { forgetBooking, hidePatient } from '../src/core/patientData.js';
import { createGraph, findNearestNode } from '../src/core/routing/graph.js';
import { lightsAhead, tripView, wayToHospital } from '../src/core/tripView.js';
import { travelTimesNow } from '../src/core/traffic/travelTimes.js';
import { DELHI, fakeOsm } from './fakeOsm.js';

const box = boxAround(DELHI, 1);
const answer = await (await fakeOsm().ask('', { headers: {}, body: new URLSearchParams({ data: `(${box.south},${box.west},${box.north},${box.east})` }) })).json();
const graph = createGraph(graphFrom(answer, box));
const near = (north, east) => findNearestNode(graph, [DELHI[0] + north, DELHI[1] + east]).node.id;

function start(severity) {
  let world = createWorld(graph, {
    ambulances: [{ id: 'a', code: 'AMB-1', nodeId: near(0.006, 0) }], hospitals: [{ id: 'h', name: 'H', nodeId: near(0, 0.006), specialties: ['general'], totalBeds: 5, freeBeds: 5 }],
  });
  ({ world } = createEmergency(graph, world, { id: 'c', type: 'other', severity, nodeId: near(-0.006, 0) }));
  return tick(graph, world).world;
}

test('the second part of the way is known at once, and ends when the patient is on board', () => {
  let world = start(1);
  const next = wayToHospital(graph, world, world.emergencies[0]);
  assert.ok(next.meters > 600 && next.seconds > 0);
  const view = tripView(graph, world.emergencies[0], world.ambulances[0], next);
  assert.ok(view.signals.length > 0 && view.signals.every(({ name, position }) => name && position.length === 2));
  while (world.emergencies[0].status !== 'TO_HOSPITAL') ({ world } = tick(graph, world));
  assert.equal(wayToHospital(graph, world, world.emergencies[0]), null);
});

test('for a critical patient the signals ahead turn green and go back after it has passed, through yellow and all-red', () => {
  let world = start(1);
  const greens = new Set();
  const states = new Map();
  while (world.emergencies.length > 0) {
    for (const [id, , colour, held] of lightsAhead(graph, world, world.ambulances[0], travelTimesNow(graph, world))) if (colour === 'GREEN' && held) greens.add(id);
    for (const { junctionId, state } of world.signals) states.set(junctionId, [...(states.get(junctionId) ?? []), state].filter((item, i, list) => item !== list[i - 1]));
    ({ world } = tick(graph, world));
  }
  assert.ok(greens.size > 1);
  for (const list of states.values()) for (const [i, state] of list.entries()) if (state === 'GREEN' && i > 0) assert.equal(list[i - 1], 'ALL_RED');
  assert.ok(world.signals.every(({ corridorFor }) => corridorFor === null));
});

test('a patient in normal condition gets no green light on purpose', () => {
  let world = start(3);
  while (world.emergencies.length > 0) {
    assert.ok(lightsAhead(graph, world, world.ambulances[0], travelTimesNow(graph, world)).every(([, , , held]) => !held));
    ({ world } = tick(graph, world));
  }
});

test('with real ambulances, or a phone that is silent, no light is shown', () => {
  const world = start(1);
  const cost = travelTimesNow(graph, world);
  assert.ok(lightsAhead(graph, world, world.ambulances[0], cost).length > 0);
  assert.deepEqual(lightsAhead(graph, { ...world, realTime: true }, world.ambulances[0], cost), []);
  assert.deepEqual(lightsAhead(graph, world, { ...world.ambulances[0], mode: 'GPS', fresh: false }, cost), []);
});

test('a booking is hidden while it is open and forgotten when it is over', () => {
  const call = { id: 'c', status: 'TO_PATIENT', position: [28.61391, 77.20901], nodeId: 'n', pin: [28.6139, 77.209], requestKey: 'k', routes: [{ edgeIds: ['e'] }], booking: { phone: '9876543210', answers: [], track: 't' } };
  assert.deepEqual(hidePatient(call), { id: 'c', status: 'TO_PATIENT', position: call.position, nodeId: 'n', requestKey: 'k', routes: call.routes, booked: true, hasPatientPlace: true });
  assert.equal(forgetBooking(call), call);
  const { patientErasedAt, ...over } = forgetBooking({ ...call, status: 'COMPLETED' });
  assert.ok(patientErasedAt);
  assert.deepEqual(over, { id: 'c', status: 'COMPLETED', position: [28.61, 77.21], nodeId: null, place: null, pin: null, pinMeters: null, requestKey: null, routes: [{ edgeIds: [] }], booking: null, wasBooked: true });
});
