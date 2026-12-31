// With real ambulances nothing simulated may look real: above all no green light that does not exist.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createTokens } from '../src/auth/tokens.js';
import { atRealTime, createEmergency, createWorld, moveByGps, tick } from '../src/core/engine.js';
import { restoreWorld, startingFleet, takeSnapshot } from '../src/core/restore.js';
import { createApp } from '../src/http/app.js';
import { routeOptionsView } from '../src/http/cityView.js';
import { createSimRunner } from '../src/sim/simRunner.js';
import { snapshotMessage } from '../src/ws/messages.js';
import { visibleTo } from '../src/ws/visibility.js';
import { squareGraph } from './helpers.js';

const graph = {
  ...squareGraph(),
  junctions: {
    list: [{ id: 'J', name: 'J', phases: 2 }], byId: new Map([['J', { id: 'J', name: 'J' }]]),
    entries: new Map([['ab', { junctionId: 'J', phase: 1 }]]), byNode: new Map([['b', 'J']]),
  },
};
const hospital = { id: 'h1', name: 'H', nodeId: 'd', specialties: ['general'], totalBeds: 5, freeBeds: 5 };
const fleet = startingFleet([{ id: 'amb', code: 'AMB-1', homeNodeId: 'a', duty: 'ON', mode: 'GPS' }], true);
function onTrip() {
  let { world } = atRealTime(createWorld(graph, { ambulances: fleet, hospitals: [hospital] }), 1_800_000_000);
  world = moveByGps(graph, world, 'amb', [0, 0.0005]).world;
  world = createEmergency(graph, world, { id: 'job', type: 'other', severity: 1, nodeId: 'c' }).world;
  return tick(graph, world);
}

test('no message says anything about a signal', () => {
  const { world, events } = onTrip();
  assert.ok(!events.some(({ type }) => type === 'SIGNAL_DECISION'));
  for (const user of [{ role: 'dispatcher' }, { role: 'driver', ambulanceId: 'amb' }]) {
    const { payload } = visibleTo(user, snapshotMessage(graph, world, { realOnly: true }));
    const [ambulance] = payload.ambulances;
    assert.deepEqual([payload.signals, ambulance.priority, ambulance.signalNow, ambulance.nextSignal, ambulance.atRed], [[], null, null, null, false]);
    assert.ok(ambulance.etaSeconds > 0);
  }
  assert.ok(routeOptionsView(graph, world, 'job').every(({ signals, signalSeconds }) => signals === null && signalSeconds === null));
});

test('an old state with the corridor on does not switch it on again', () => {
  const { world } = onTrip();
  const saved = { ...takeSnapshot(world), corridor: { enabled: true, thresholdSeconds: 10 } };
  const fresh = atRealTime(createWorld(graph, { ambulances: fleet, hospitals: [hospital] }), 1_800_000_001).world;
  assert.equal(restoreWorld(graph, fresh, saved, []).world.corridor.enabled, false);
});

test('a state of real ambulances does not switch the corridor off in the simulation', () => {
  const simulation = createWorld(graph, { ambulances: [{ id: 'amb', code: 'AMB-1', nodeId: 'a' }], hospitals: [hospital] });
  assert.equal(restoreWorld(graph, simulation, takeSnapshot({ ...onTrip().world, emergencies: [] }), []).world.corridor.enabled, true);
});

test('nobody can switch the corridor on, and the hospital learns that its times are estimates', async (t) => {
  const runner = createSimRunner({ graph, world: onTrip().world, realOnly: true, onState() {}, onEvents() {}, onError: assert.fail });
  const tokens = createTokens('x'.repeat(40));
  const server = createServer(createApp({ graph: squareGraph(), runner, tokens, realOnly: true, allowedOrigins: [], pingDb: async () => {} }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const send = (method, path, user, body) => fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
    method, body: body && JSON.stringify(body), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens.sign({ id: 'u', username: 'u', ...user })}` },
  });
  for (const body of [{ corridorEnabled: true }, { corridorThreshold: 20 }]) assert.equal((await send('PATCH', '/simulation', { role: 'admin' }, body)).status, 409);
  assert.equal(runner.getWorld().corridor.enabled, false);
  assert.equal((await (await send('GET', '/hospital', { role: 'hospital', hospitalId: 'h1' })).json()).realOnly, true);
});
