// What is on board of an ambulance: shown and warned about, never decided by the program.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assignmentOptions } from '../src/core/assignment.js';
import { atRealTime, createEmergency, createWorld, moveByGps } from '../src/core/engine.js';
import { moveAmbulance, setLevel } from '../src/core/fleet.js';
import { startingFleet } from '../src/core/restore.js';
import { ambulanceChoices } from '../src/core/shadow.js';
import { equipmentDoubt } from '../src/core/suitability.js';
import { findProblems } from '../src/monitor.js';
import { snapshotMessage } from '../src/ws/messages.js';
import { squareGraph } from './helpers.js';

const graph = squareGraph();
const HOSPITAL = { id: 'h1', name: 'Hospital', nodeId: 'd', specialties: ['cardiac', 'general'], totalBeds: 9, freeBeds: 9 };

function realWorld(levels) {
  const ambulances = levels.map((level, i) => ({ id: `a${i}`, code: `AMB-${i}`, nodeId: 'a', duty: 'ON', mode: 'GPS', level }));
  let { world } = atRealTime(createWorld(graph, { ambulances, hospitals: [HOSPITAL] }), 1_800_000_000);
  for (const { id } of ambulances) ({ world } = moveByGps(graph, world, id, [0, 0]));
  return world;
}
const callIn = (world, severity) => {
  const { world: next, emergency } = createEmergency(graph, world, { id: 'e1', type: 'cardiac', severity, nodeId: 'c' });
  return { world: next, emergency };
};

test('only a critical patient with a basic or unknown ambulance is doubtful', () => {
  assert.equal(equipmentDoubt(1, 'BASIC'), 'BASIC');
  assert.equal(equipmentDoubt(1, null), 'UNKNOWN');
  assert.equal(equipmentDoubt(1, undefined), 'UNKNOWN');
  assert.equal(equipmentDoubt(1, 'ADVANCED'), null);
  for (const severity of [2, 3]) assert.equal(equipmentDoubt(severity, 'BASIC'), null);
});

test('the list for a dispatcher says what is on board, and the order stays by time', () => {
  const { world } = callIn(realWorld(['BASIC', 'ADVANCED', null]), 1);
  const options = assignmentOptions(graph, world, 'e1');
  assert.deepEqual(options.map(({ code, level, doubt }) => [code, level, doubt]), [['AMB-0', 'BASIC', 'BASIC'], ['AMB-1', 'ADVANCED', null], ['AMB-2', null, 'UNKNOWN']]);
  assert.deepEqual(ambulanceChoices(world).map(({ level }) => level), ['BASIC', 'ADVANCED', null]);
});

test('the simulation knows nothing of it', () => {
  const world = createWorld(graph, { ambulances: [{ id: 'a0', code: 'AMB-0', nodeId: 'a' }], hospitals: [HOSPITAL] });
  const [option] = assignmentOptions(graph, callIn(world, 1).world, 'e1');
  assert.ok(!('level' in option) && !('doubt' in option));
  assert.ok(!('level' in snapshotMessage(graph, world, {}).payload.ambulances[0]));
});

test('the level survives a restart and a move, can change during a trip, and reaches the page', () => {
  const [ambulance] = startingFleet([{ id: 'a0', code: 'AMB-0', homeNodeId: 'a', duty: 'ON', mode: 'GPS', level: 'ADVANCED' }], true);
  assert.equal(ambulance.level, 'ADVANCED');
  let world = realWorld(['BASIC']);
  assert.equal(moveAmbulance(graph, world, 'a0', 'b').world.ambulances[0].level, 'BASIC');
  world = { ...world, ambulances: world.ambulances.map((item) => ({ ...item, status: 'TO_PATIENT' })) };
  const changed = setLevel(world, 'a0', 'ADVANCED');
  assert.deepEqual(changed.events, [{ type: 'FLEET_CHANGED' }]);
  assert.equal(snapshotMessage(graph, changed.world, {}).payload.ambulances[0].level, 'ADVANCED');
  assert.equal(setLevel(world, 'a0', null).world.ambulances[0].level, null);
});

test('an alert when a critical patient waits for a basic ambulance, but not when people have decided', () => {
  const ask = (level, more = {}) => {
    const world = { ...realWorld([level]), emergencies: [{ id: 'e1', severity: 1, status: 'TO_PATIENT', ambulanceId: 'a0', times: { created: 1_800_000_000 } }], ...more };
    return [...findProblems({ world, realOnly: true, databaseOk: true, savingLate: false, errors: 0 }).keys()];
  };
  assert.deepEqual(ask('BASIC'), ['equipment']);
  assert.deepEqual(ask('ADVANCED'), []);
  assert.deepEqual(ask('BASIC', { shadow: true }), []);
});
