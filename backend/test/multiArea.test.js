// Two hospitals in two cities on one server. Nobody may reach the other one, and a problem in one stays there.

import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import WebSocket from 'ws';
import { DEFAULT_AREA } from '../src/areas/geometry.js';
import { distanceMeters } from '../src/core/geo.js';
import { DELHI, MUMBAI } from './fakeOsm.js';
import { addArea, startServer, until } from './multiServer.js';
import { ROUTES, ID } from './routeRoles.js';

async function twoCities(t, options) {
  const server = await startServer(options);
  t.after(() => server.stop());
  const delhi = await addArea(server, { name: 'Delhi Care', centre: DELHI });
  const mumbai = await addArea(server, { name: 'Mumbai Care', centre: MUMBAI });
  return { server, delhi, mumbai, admin: server.tokenOf({ id: 'admin', username: 'admin', role: 'admin' }) };
}
const callIn = async (server, { tokens, centre }, more) => {
  const { status, body } = await server.send('POST', '/emergencies', { token: tokens.dispatcher, body: { type: 'accident', severity: 1, position: [centre[0] - 0.004, centre[1]], ...more } });
  assert.equal(status, 201, JSON.stringify(body));
  return body;
};

test('everybody gets the map, the ambulances and the calls of the own area only', async (t) => {
  const { server, delhi, mumbai } = await twoCities(t);
  for (const city of [delhi, mumbai]) {
    const { body: area } = await server.send('GET', '/area', { token: city.tokens.driver });
    assert.deepEqual([area.id, area.centre, area.status, area.hasPredictions], [city.id, city.centre, 'READY', false]);
    assert.ok(area.signalCount > 3);
    const { body: network } = await server.send('GET', '/network', { token: city.tokens.dispatcher });
    assert.ok(network.roads.length > 50);
    for (const [place] of network.roads) assert.ok(distanceMeters(place, city.centre) < 2000);
    const { body: fleet } = await server.send('GET', '/ambulances', { token: city.tokens.dispatcher });
    assert.deepEqual(fleet.map(({ id }) => id), city.ambulances.map(({ id }) => id));
  }
  // Both have an AMB-1, and both hospitals may have the same name.
  const call = await callIn(server, delhi);
  assert.deepEqual((await server.send('GET', '/emergencies', { token: mumbai.tokens.dispatcher })).body, []);
  assert.equal((await server.send('GET', `/emergencies/${call.id}`, { token: mumbai.tokens.dispatcher })).status, 404);
  assert.equal((await server.send('GET', `/emergencies/${call.id}`, { token: delhi.tokens.dispatcher })).status, 200);
});

test('a changed id, header or token part does not open another area', async (t) => {
  const { server, delhi, mumbai } = await twoCities(t);
  const call = await callIn(server, delhi);
  const before = JSON.stringify(await server.repos.of(delhi.id).ambulances.listActive());
  const ids = { ambulances: delhi.ambulances[1].id, hospitals: delhi.hospital.id, emergencies: call.id, users: `driver-${delhi.id}`, hospital: call.id };
  const admin = server.tokenOf({ id: 'other', username: 'x', role: 'admin' });
  const mumbaiOnly = { 'X-Area': delhi.id }; // only an admin may ask for another area
  let tried = 0;
  for (const [method, path, roles] of ROUTES) {
    if (!path.includes(ID)) continue;
    const real = path.replace(ID, ids[path.split('/')[1]] ?? call.id);
    for (const role of roles.filter((each) => each !== 'admin')) {
      const { status } = await server.send(method, real, { token: mumbai.tokens[role], headers: mumbaiOnly, body: method === 'GET' ? undefined : bodyFor(path, delhi) });
      assert.ok(status >= 400 && status < 500, `${role} ${method} ${real} answered ${status}`);
      tried += 1;
    }
  }
  assert.ok(tried > 15);
  for (const role of ['dispatcher', 'driver', 'hospital', 'ownDispatcher']) {
    assert.equal((await server.send('GET', '/area', { token: mumbai.tokens[role], area: delhi.id })).body.id, mumbai.id, role);
  }
  assert.equal((await server.send('GET', '/areas', { token: mumbai.tokens.dispatcher })).status, 403);
  // An area that somebody writes into the login breaks its signature.
  const [head, payload, signature] = mumbai.tokens.dispatcher.split('.');
  const changed = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, 'base64url')), areaId: delhi.id })).toString('base64url');
  assert.equal((await server.send('GET', '/area', { token: `${head}.${changed}.${signature}` })).status, 401);
  // In Mumbai an admin does not reach an ambulance of Delhi either, and in Delhi does.
  assert.equal((await server.send('DELETE', `/ambulances/${delhi.ambulances[1].id}`, { token: admin, area: mumbai.id })).status, 404);
  assert.equal(JSON.stringify(await server.repos.of(delhi.id).ambulances.listActive()), before);
  assert.equal((await server.send('GET', '/ambulances', { token: admin, area: delhi.id })).body.length, 2);
  assert.equal((await server.send('GET', '/ambulances', { token: admin })).body[0].id, 'home-ambulance');
  assert.equal((await server.send('GET', '/ambulances', { token: admin, area: 'nowhere' })).status, 404);
});

/** A body that the route would accept, so that it is the area which stops it. */
function bodyFor(path, { hospital, ambulances, centre }) {
  if (path.endsWith('/assign')) return { ambulanceId: ambulances[1].id };
  if (path.endsWith('/hospital')) return { hospitalId: hospital.id };
  if (path.endsWith('/reposition')) return { position: centre };
  if (path.endsWith('/duty')) return { onDuty: false };
  if (path.endsWith('/place')) return { address: 'x' };
  if (path.endsWith('/answer')) return { accepted: false };
  return {};
}

test('live messages stay in their area, and an admin hears only the one that was chosen', async (t) => {
  const { server, delhi, mumbai, admin } = await twoCities(t);
  const pages = {
    mumbai: await server.listen(mumbai.tokens.dispatcher, delhi.id), // asks for Delhi, but may not
    delhi: await server.listen(delhi.tokens.dispatcher),
    driver: await server.listen(delhi.tokens.driver),
    admin: await server.listen(admin, delhi.id),
    home: await server.listen(admin),
  };
  const call = await callIn(server, delhi);
  await until(() => pages.delhi.of('emergency.updated').length > 0 && pages.admin.of('emergency.updated').length > 0 && pages.mumbai.of('state').length > 3);
  for (const page of [pages.mumbai, pages.home]) {
    const text = JSON.stringify(page.seen);
    for (const secret of [call.id, delhi.hospital.id, ...delhi.ambulances.map(({ id }) => id), 'Delhi Care']) assert.ok(!text.includes(secret), secret);
  }
  assert.ok(JSON.stringify(pages.mumbai.seen).includes('Mumbai Care'));
  // A race of one area does not exist in the other one.
  const { body: race } = await server.send('POST', '/races', { token: delhi.tokens.dispatcher, body: { position: [DELHI[0] - 0.004, DELHI[1]], type: 'accident', severity: 1 } });
  pages.mumbai.socket.send(JSON.stringify({ type: 'race.join', payload: { raceId: race.id } }));
  await until(() => pages.mumbai.of('error').length > 0);
  assert.equal(pages.mumbai.seen.filter(({ type }) => type.startsWith('race.')).length, 0);
  assert.deepEqual((await server.send('GET', '/races', { token: mumbai.tokens.dispatcher })).body, []);
});

test('an error in one area restarts only that one, and its call goes on', async (t) => {
  const { server, delhi, mumbai } = await twoCities(t);
  const call = await callIn(server, delhi);
  const [broken, healthy, home] = [delhi.id, mumbai.id, DEFAULT_AREA].map((id) => server.manager.get(id));
  const page = await server.listen(delhi.tokens.dispatcher);
  broken.runner.change((world) => ({ world: { ...world, ambulances: null }, events: [] })); // the next tick fails
  const fresh = await until(() => { const now = server.manager.get(delhi.id); return now && now !== broken && now; }, 'the restart');
  assert.equal(server.manager.get(mumbai.id), healthy);
  assert.equal(server.manager.get(DEFAULT_AREA), home);
  assert.ok(server.problems.some((text) => text.includes('One area stopped')));
  assert.deepEqual(fresh.runner.getWorld().emergencies.map(({ id }) => id), [call.id]);
  await until(() => page.of('snapshot').length > 1, 'the new picture');
  assert.equal((await server.send('GET', `/emergencies/${call.id}`, { token: delhi.tokens.dispatcher })).status, 200);
});

test('an area without visitors stops, but never with an open call, and starts again when needed', async (t) => {
  let clock = Date.now();
  const { server, delhi, mumbai } = await twoCities(t, { manager: { now: () => clock } });
  await callIn(server, delhi);
  await server.send('GET', '/ambulances', { token: mumbai.tokens.dispatcher });
  clock += 11 * 60_000;
  const page = await server.listen(mumbai.tokens.dispatcher);
  clock += 11 * 60_000;
  await server.manager.closeIdle();
  assert.ok(server.manager.get(mumbai.id), 'a page is open');
  page.socket.close();
  await page.closed;
  await until(async () => { await server.manager.closeIdle(); return !server.manager.get(mumbai.id); }, 'the stop');
  assert.ok(server.manager.get(delhi.id), 'an open call');
  assert.ok(server.manager.get(DEFAULT_AREA), 'the built-in area always runs');
  // Ten pages at the same moment start it once.
  const answers = await Promise.all(Array.from({ length: 10 }, () => server.send('GET', '/ambulances', { token: mumbai.tokens.dispatcher })));
  assert.ok(answers.every(({ status, body }) => status === 200 && body.length === 2));
});

test('a visitor who leaves while the area is still starting does not keep it running for ever', async (t) => {
  let clock = Date.now();
  const { server, delhi } = await twoCities(t, { manager: { now: () => clock } });
  clock += 11 * 60_000;
  await until(async () => { await server.manager.closeIdle(); return !server.manager.get(delhi.id); });
  const { load } = server.repos.graphs;
  let started;
  const loading = new Promise((resolve) => { started = resolve; });
  let goOn;
  server.repos.graphs.load = async (id) => { started(); await new Promise((resolve) => { goOn = resolve; }); return load(id); };
  const leaving = new AbortController();
  const asked = fetch(`http://127.0.0.1:${server.port}/api/ambulances`, { headers: { Authorization: `Bearer ${delhi.tokens.dispatcher}` }, signal: leaving.signal }).catch(() => 'left');
  await loading;
  leaving.abort();
  assert.equal(await asked, 'left');
  await new Promise((resolve) => { setTimeout(resolve, 100); }); // the server notices it
  goOn();
  await until(() => server.manager.get(delhi.id), 'the start');
  clock += 11 * 60_000;
  await until(async () => { await server.manager.closeIdle(); return !server.manager.get(delhi.id); }, 'the stop');
});

test('a full server says so, and makes room where nobody is', async (t) => {
  const { server, delhi, mumbai } = await twoCities(t, { config: { maxLiveAreas: 2 } });
  await server.send('GET', '/ambulances', { token: mumbai.tokens.dispatcher });
  assert.equal((await server.send('GET', '/ambulances', { token: delhi.tokens.dispatcher })).status, 200);
  assert.equal(server.manager.get(mumbai.id), null, 'it had to make room');
  await callIn(server, delhi);
  const { status, body } = await server.send('GET', '/ambulances', { token: mumbai.tokens.dispatcher });
  assert.deepEqual([status, body.error.code], [503, 'AREAS_FULL']);
  const page = await server.listen(mumbai.tokens.dispatcher);
  assert.equal(page.seen[0].payload.code, 'AREAS_FULL');
});

test('large areas count by their roads, also when two start at the same moment', async (t) => {
  const { server, delhi, mumbai } = await twoCities(t, { config: { maxLiveRoads: 200 } });
  const [a, b] = (await server.repos.areas.listAll()).filter(({ builtIn }) => !builtIn).map(({ roadCount }) => roadCount);
  assert.ok(a < 200 && b < 200 && a + b > 200, `${a} and ${b} roads`);
  const answers = await Promise.all([delhi, mumbai].map(({ tokens }) => server.send('GET', '/ambulances', { token: tokens.dispatcher })));
  assert.ok(answers.every(({ status }) => [200, 503].includes(status)) && answers.some(({ status }) => status === 200));
  assert.equal(server.manager.list().length, 2, 'the built-in one and one more');
});

test('after a restart of the server an open call goes on in its area', async (t) => {
  const first = await startServer();
  const delhi = await addArea(first, { name: 'Delhi Care' });
  const call = await callIn(first, delhi);
  await until(() => first.manager.get(delhi.id).runner.getWorld().emergencies[0]?.status === 'TO_PATIENT');
  await first.stop();
  const second = await startServer({ kept: first.kept });
  t.after(() => second.stop());
  const runtime = second.manager.get(delhi.id);
  assert.ok(runtime, 'it runs before anybody asks');
  assert.deepEqual(runtime.runner.getWorld().emergencies.map(({ id, status }) => [id, status]), [[call.id, 'TO_PATIENT']]);
  assert.equal(second.osm.asked.length, 0, 'the map comes from the database');
});

test('two overlapping areas have the same crossing, each with its own signal', async (t) => {
  const server = await startServer();
  t.after(() => server.stop());
  const a = await addArea(server, { name: 'North' });
  const b = await addArea(server, { name: 'South', centre: [DELHI[0] - 0.004, DELHI[1]] });
  const signals = await Promise.all([a, b].map(({ tokens }) => server.send('GET', '/signals', { token: tokens.dispatcher }).then(({ body }) => body)));
  const shared = signals[0].find(({ junctionId }) => signals[1].some((other) => other.junctionId === junctionId));
  assert.ok(shared);
  const admin = server.tokenOf({ id: 'admin', username: 'admin', role: 'admin' });
  const timings = { green: [41, 42], yellow: 3, allRed: 2 };
  const { status, body } = await server.send('PATCH', `/signals/${shared.junctionId}`, { token: admin, area: a.id, body: timings });
  assert.equal(status < 300, true, JSON.stringify(body));
  const after = await Promise.all([a, b].map(({ tokens }) => server.send('GET', '/signals', { token: tokens.dispatcher }).then((answer) => answer.body.find(({ junctionId }) => junctionId === shared.junctionId).timings)));
  assert.notDeepEqual(after[0], after[1]);
  const [logA, logB] = await Promise.all([a, b].map(({ id }) => server.send('GET', '/audit', { token: admin, area: id })));
  assert.deepEqual([logA.body.length, logB.body.length], [1, 0]);
});

test('an area whose map is not ready says so, and planned spots are off without predictions', async (t) => {
  const server = await startServer({ build: () => new Promise(() => {}) });
  t.after(() => server.stop());
  const { repos } = server;
  await repos.areas.create({ id: 'new', name: 'New', centre: DELHI, bbox: {} });
  const token = server.tokenOf({ id: 'u', username: 'u', role: 'dispatcher', areaId: 'new' });
  assert.equal((await server.send('GET', '/area', { token })).body.status, 'PENDING');
  const { status, body } = await server.send('GET', '/network', { token });
  assert.deepEqual([status, body.error.code], [409, 'AREA_NOT_READY']);
  const page = await server.listen(token);
  assert.equal(page.seen[0].payload.code, 'AREA_NOT_READY');
  const home = server.tokenOf({ id: 'h', username: 'h', role: 'dispatcher' });
  const { status: expected, body: why } = await server.send('GET', '/coverage/expected', { token: home });
  assert.deepEqual([expected, why.error.code], [409, 'NO_PREDICTIONS']);
});

test('a login that arrived while the server was busy for a long time is still read', async (t) => {
  const { server, delhi } = await twoCities(t);
  const socket = new WebSocket(`ws://127.0.0.1:${server.port}/ws`, { origin: 'http://test.local' });
  t.after(() => socket.terminate());
  const seen = [];
  socket.on('message', (data) => seen.push(JSON.parse(data).type));
  socket.on('close', (code) => seen.push(code));
  await once(socket, 'open');
  socket.send(JSON.stringify({ type: 'auth', payload: { token: delhi.tokens.dispatcher } }));
  const until5 = Date.now() + 5300; // longer than the time for a login
  while (Date.now() < until5); // nothing else can run, as in a long calculation
  await until(() => seen.length > 0, 'an answer');
  assert.equal(seen[0], 'auth.ok');
});
