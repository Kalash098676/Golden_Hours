// Two servers, one decides. The lease in memory behaves like the one in the database, see failover.test.js for the real one.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createEmergency, createWorld } from '../src/core/engine.js';
import { adoptCalls } from '../src/core/restore.js';
import { createStandbyApp } from '../src/http/standby.js';
import { createLeadership, LEASE_MS } from '../src/sim/leadership.js';
import { createSimRunner } from '../src/sim/simRunner.js';
import { squareGraph } from './helpers.js';

/** The clock of the database, which both servers share. */
function shared() {
  const record = { owner: null, term: 0, until: 0, now: 0 };
  return {
    record,
    leaseOf: (owner, isOnline = () => true) => {
      const online = () => { if (!isOnline()) throw new Error('no database'); };
      return {
        async take() { online(); if (record.until >= record.now) return null; Object.assign(record, { owner, term: record.term + 1, until: record.now + LEASE_MS }); return record.term; },
        async renew(term) { online(); if (record.owner !== owner || record.term !== term) return false; record.until = record.now + LEASE_MS; return true; },
        async release(term) { online(); if (record.owner === owner && record.term === term) record.until = -1; },
      };
    },
  };
}
const quiet = { onError() {}, onLost() {} };

test('a server that cannot renew stops deciding before another one can start', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { record, leaseOf } = shared();
  let online = true;
  let lost = 0;
  const clocks = { steady: () => record.now, wall: () => record.now };
  const a = createLeadership({ ...quiet, ...clocks, lease: leaseOf('a', () => online), onLost: () => { lost += 1; } });
  const b = createLeadership({ ...quiet, ...clocks, lease: leaseOf('b') });
  record.now = 1;
  assert.deepEqual([await a.take(), await b.take(), a.getTerm()], [true, false, 1]);
  online = false;
  let stoppedAt = null;
  let startedAt = null;
  for (; startedAt === null; record.now += 500) {
    await a.renew();
    if (stoppedAt === null && !a.isLeading()) stoppedAt = record.now;
    if (await b.take()) startedAt = record.now;
    assert.ok(!(a.isLeading() && b.isLeading()), `both at ${record.now}`);
  }
  assert.ok(startedAt - stoppedAt >= 2500, `${stoppedAt} then ${startedAt}`);
  online = true;
  await a.renew();
  assert.deepEqual([lost, a.isLeading(), b.isLeading(), b.getTerm()], [1, false, true, 2]);
  await a.renew();
  assert.equal(lost, 1);
});

test('a short loss of contact is survived if nobody else took over', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { record, leaseOf } = shared();
  let online = true;
  const a = createLeadership({ ...quiet, lease: leaseOf('a', () => online), steady: () => record.now, wall: () => record.now });
  record.now = 1;
  await a.take();
  online = false;
  record.now += 60_000;
  await a.renew();
  assert.equal(a.isLeading(), false);
  online = true;
  await a.renew();
  assert.deepEqual([a.isLeading(), a.getTerm()], [true, 1]);
});

test('sleep and a changed clock count as lost time', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  for (const moves of ['steady', 'wall']) {
    const time = { steady: 1000, wall: 1000 };
    const { record, leaseOf } = shared();
    record.now = 1;
    const a = createLeadership({ ...quiet, lease: leaseOf('a'), steady: () => time.steady, wall: () => time.wall });
    await a.take();
    assert.ok(a.isLeading());
    time[moves] += LEASE_MS;
    assert.ok(!a.isLeading(), moves);
  }
});

test('a planned stop hands over at once', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { record, leaseOf } = shared();
  record.now = 1;
  const [a, b] = ['a', 'b'].map((owner) => createLeadership({ ...quiet, lease: leaseOf(owner), steady: () => record.now, wall: () => record.now }));
  await a.take();
  await a.stop();
  assert.deepEqual([a.isLeading(), await b.take()], [false, true]);
});

test('without the right to decide nothing in the city changes', () => {
  const graph = squareGraph();
  let may = true;
  const sent = [];
  const runner = createSimRunner({ graph, world: createWorld(graph, { ambulances: [{ id: 'a', code: 'A', nodeId: 'a' }] }), mayDecide: () => may, onState: () => sent.push('state'), onEvents() {}, onError: assert.fail });
  const add = () => runner.createEmergency({ id: 'job', type: 'other', severity: 1, nodeId: 'c' });
  may = false;
  const before = runner.getWorld();
  for (let i = 0; i < 10; i++) runner.step(100);
  assert.throws(add, (error) => error.code === 'STANDBY');
  assert.deepEqual([runner.getWorld() === before, sent], [true, []]);
  may = true;
  add();
  runner.step(200);
  assert.deepEqual([runner.getWorld().emergencies[0].status, sent.length], ['TO_PATIENT', 1]);
});

test('a waiting server is alive but not ready, and the website may read why', async (t) => {
  const server = createServer(createStandbyApp({ allowedOrigins: ['https://site.test'] }));
  t.after(() => server.close());
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const ask = (path, method = 'GET') => fetch(`http://127.0.0.1:${server.address().port}${path}`, { method, headers: { Origin: 'https://site.test' } });
  assert.equal((await ask('/api/alive')).status, 200);
  for (const [path, method] of [['/api/ready'], ['/api/health'], ['/api/emergencies', 'POST'], ['/api/tracker/positions', 'POST']]) {
    const response = await ask(path, method);
    assert.deepEqual([response.status, (await response.json()).error.code, response.headers.get('access-control-allow-origin')], [503, 'STANDBY', 'https://site.test'], path);
  }
});

test('a call that the old server was just saving starts again, and only once', () => {
  const graph = squareGraph();
  const world = createWorld(graph, { ambulances: [] });
  const { emergency } = createEmergency(graph, world, { id: 'late', type: 'other', severity: 1, nodeId: 'c' });
  const call = { ...emergency, status: 'TO_PATIENT', ambulanceId: 'gone', offer: { ambulanceId: 'gone', at: 1 } };
  const first = adoptCalls(world, [call]);
  assert.deepEqual([first.world.emergencies[0].status, first.world.emergencies[0].ambulanceId, first.world.emergencies[0].offer, first.events.length], ['WAITING', null, null, 1]);
  assert.equal(adoptCalls(first.world, [call]).events.length, 0);
});
