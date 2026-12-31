// What happens when things go wrong at the same moment or in the wrong order,
// over HTTP, with the real rules behind it.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, test } from 'node:test';
import { createTokens } from '../src/auth/tokens.js';
import { createWorld } from '../src/core/engine.js';
import { createApp } from '../src/http/app.js';
import { createSimRunner } from '../src/sim/simRunner.js';
import { memoryNamed, squareGraph } from './helpers.js';

const graph = squareGraph();
const tokens = createTokens('x'.repeat(40));
const admin = tokens.sign({ id: 'u1', username: 'admin', role: 'admin' });
const servers = [];
after(() => servers.forEach((each) => { each.close(); each.closeAllConnections(); }));

async function start({ ambulances = 1, hospitals = 1, ...options } = {}) {
  const fleet = [...Array(ambulances).keys()].map((i) => ({ id: `a${i}`, code: `AMB-${i + 1}`, nodeId: 'a' }));
  const list = [...Array(hospitals).keys()].map((i) => ({ id: `h${i}`, name: `Hospital ${i}`, nodeId: 'bd'[i], specialties: ['general', 'trauma'], totalBeds: 5, freeBeds: 5 }));
  const runner = createSimRunner({ graph, world: createWorld(graph, { ambulances: fleet, hospitals: list }), onState() {}, onEvents() {}, onError: assert.fail });
  let ids = 0;
  const server = createServer(createApp({
    graph, runner, tokens, allowedOrigins: [], pingDb: async () => {},
    ambulances: memoryNamed('code', fleet), hospitals: memoryNamed('name', list),
    emergencies: { newId: () => String(++ids).padStart(24, '0'), listRecent: async () => [], findByRequestKey: async () => null },
    ...options,
  }));
  servers.push(server);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const send = async (method, path, body, token = admin) => {
    const answer = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body && JSON.stringify(body),
    });
    return { status: answer.status, body: answer.status === 204 ? null : await answer.json() };
  };
  const seconds = (count) => { for (let i = 0; i < count * 10; i++) runner.step(100); };
  return { runner, send, seconds, world: () => runner.getWorld() };
}
const call = { position: [0.001, 0.001], type: 'other', severity: 1 };

test('two calls at the same moment never share an ambulance, and the second one is not lost', async () => {
  const { send, seconds, world } = await start();
  const answers = await Promise.all([send('POST', '/emergencies', { ...call, severity: 3 }), send('POST', '/emergencies', call)]);
  assert.deepEqual(answers.map(({ status }) => status), [201, 201]);
  assert.notEqual(answers[0].body.id, answers[1].body.id);
  seconds(1);
  assert.deepEqual(world().emergencies.map(({ status }) => status).sort(), ['TO_PATIENT', 'WAITING']);
  for (let i = 0; i < 60 && world().emergencies.length > 0; i++) seconds(60);
  assert.equal(world().emergencies.length, 0, 'both patients reached a hospital');
});

test('without any ambulance a call waits, and the first new ambulance takes it', async () => {
  const { send, seconds, world } = await start({ ambulances: 0 });
  assert.equal((await send('POST', '/emergencies', call)).status, 201);
  seconds(30);
  assert.equal(world().emergencies[0].status, 'WAITING');
  assert.equal((await send('POST', '/ambulances', { code: 'AMB-9', position: [0, 0] })).status, 201);
  seconds(1);
  assert.equal(world().emergencies[0].status, 'TO_PATIENT');
});

test('an ambulance or hospital that is needed for a trip cannot disappear, a free one can', async () => {
  const { send, seconds, world } = await start({ ambulances: 2, hospitals: 2 });
  const { body: { id } } = await send('POST', '/emergencies', call);
  seconds(1);
  const trip = world().emergencies.find((emergency) => emergency.id === id);
  assert.equal((await send('DELETE', `/ambulances/${trip.ambulanceId}`)).status, 409);
  assert.equal((await send('DELETE', `/hospitals/${trip.hospitalId}`)).status, 409);
  const other = world().ambulances.find((ambulance) => ambulance.id !== trip.ambulanceId);
  assert.equal((await send('DELETE', `/ambulances/${other.id}`)).status, 204);
  const free = world().hospitals.find((hospital) => hospital.id !== trip.hospitalId);
  assert.equal((await send('DELETE', `/hospitals/${free.id}`)).status, 204);
  assert.equal(world().emergencies[0].ambulanceId, trip.ambulanceId, 'the trip goes on');
});

test('a hospital that fills up during a trip still takes the patient whose bed is reserved', async () => {
  const { send, seconds, world } = await start({ ambulances: 2 });
  await send('POST', '/emergencies', call);
  seconds(1);
  assert.equal((await send('PATCH', '/hospitals/h0', { freeBeds: 0 })).status, 200);
  await send('POST', '/emergencies', call); // no bed is left for this one
  for (let i = 0; i < 20 && world().emergencies.length > 1; i++) seconds(30);
  assert.equal(world().emergencies.length, 1, 'the first patient has arrived');
  assert.equal(world().emergencies[0].status, 'ON_SCENE');
  await send('PATCH', '/hospitals/h0', { freeBeds: 1 });
  for (let i = 0; i < 20 && world().emergencies.length > 0; i++) seconds(30);
  assert.equal(world().emergencies.length, 0);
});

test('places that cannot be right are refused, and nothing is created', async () => {
  const { send, world } = await start();
  const wrong = [undefined, null, 'here', [], [0], [0, 0, 0], ['0', '0'], [null, 0], [91, 0], [0, 181], [12.9, 77.6], { lat: 0, lon: 0 }];
  for (const position of wrong) {
    const { status, body } = await send('POST', '/emergencies', { ...call, position });
    assert.equal(status, 400, JSON.stringify(position));
    assert.ok(['INVALID_INPUT', 'OUTSIDE_AREA'].includes(body.error.code));
  }
  assert.equal(world().emergencies.length, 0);
});

test('without the database the health check says so, live calls go on, and errors show no details', async (t) => {
  t.mock.method(console, 'error', () => {});
  const down = async () => { throw new Error('secret-host refused'); };
  const { send, seconds, world } = await start({ pingDb: down, emergencies: { newId: () => 'a'.repeat(24), listRecent: down } });
  assert.deepEqual(await send('GET', '/health'), { status: 503, body: { server: 'ok', database: 'unavailable', calls: 'saved' } });
  assert.equal((await send('GET', '/alive')).status, 200, 'the host must not restart the server for this');
  const failed = await send('GET', '/emergencies');
  assert.equal(failed.status, 500);
  assert.ok(!JSON.stringify(failed.body).includes('secret-host'));
  assert.equal((await send('POST', '/emergencies', call)).status, 201);
  seconds(1);
  assert.equal(world().emergencies[0].status, 'TO_PATIENT');
});

test('only staff can close a trip by hand, and only one that is stuck', async () => {
  const { send, seconds, world } = await start({ hospitals: 0 });
  await send('POST', '/emergencies', call);
  const [{ id }] = world().emergencies;
  const close = (body, token) => send('POST', `/emergencies/${id}/close`, body, token);
  assert.equal((await close({ outcome: 'arrived' })).status, 409, 'nobody has reached the patient');
  seconds(400);
  assert.equal(world().emergencies[0].status, 'ON_SCENE', 'no hospital was found');
  for (const role of ['driver', 'hospital']) assert.equal((await close({ outcome: 'arrived' }, tokens.sign({ id: role, username: role, role }))).status, 403);
  for (const body of [{}, { outcome: 'completed' }, { outcome: 'arrived', by: 'x' }]) assert.equal((await close(body)).status, 400);
  assert.equal((await close({ outcome: 'other_vehicle' })).status, 204);
  assert.equal((await close({ outcome: 'other_vehicle' })).status, 409, 'a second click');
  assert.deepEqual([world().emergencies.length, world().ambulances[0].status], [0, 'AVAILABLE']);
});

test('with a real fleet the simulator drives nobody, and time cannot be changed', async () => {
  const { send, seconds, world } = await start({ ambulances: 0, realOnly: true });
  assert.equal((await send('POST', '/ambulances', { code: 'AMB-9', position: [0, 0] })).status, 201);
  assert.deepEqual([world().ambulances[0].duty, world().ambulances[0].mode], ['NEW', null]);
  await send('POST', '/emergencies', { ...call, requestKey: 'x'.repeat(20) });
  seconds(60);
  assert.equal(world().emergencies[0].status, 'WAITING');
  for (const body of [{ paused: true }, { speed: 10 }]) assert.equal((await send('PATCH', '/simulation', body)).status, 409);
  assert.equal((await send('PATCH', '/simulation', { corridorEnabled: false })).status, 200);
});

test('when the database is down, the ambulance still goes and the answer says that the call is not saved', async () => {
  const { send, seconds, world } = await start({ waitUntilSaved: async () => false });
  const { status, body } = await send('POST', '/emergencies', call);
  assert.deepEqual([status, body.saved], [201, false]);
  seconds(1);
  assert.equal(world().emergencies[0].status, 'TO_PATIENT');
  assert.equal((await (await start()).send('POST', '/emergencies', call)).body.saved, true);
});
