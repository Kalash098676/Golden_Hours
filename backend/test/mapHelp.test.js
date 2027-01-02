// OpenStreetMap refuses the server, and the browser of an admin brings the roads instead.

import assert from 'node:assert/strict';
import { once } from 'node:events';
import { connect } from 'node:net';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { buildArea } from '../src/areas/buildArea.js';
import { buildInWorker } from '../src/areas/buildInWorker.js';
import { boxAround } from '../src/areas/geometry.js';
import { MAP_FORMAT } from '../src/areas/mapFormat.js';
import { DownloadError, downloadRoads, roadQuery, serversWith, UploadError } from '../src/areas/osm.js';
import { SERVERS } from '../src/areas/overpassServers.js';
import { readRoads } from '../src/areas/uploadedRoads.js';
import { readConfig } from '../src/config.js';
import { DELHI, fakeOsm, MUMBAI } from './fakeOsm.js';
import { addArea, startServer, until } from './multiServer.js';

const BOX = boxAround(DELHI, 1);
/** What a browser gets from OpenStreetMap for a query. */
const answerTo = async (query) => (await fakeOsm().ask('', { body: new URLSearchParams({ data: query }) })).json();
const GZIP = { 'Content-Type': 'application/gzip' };

/** A server that OpenStreetMap refuses, with one approved hospital in Delhi. */
async function refusedServer(t, { waitMs = [3600_000], ...options } = {}) {
  let isRefused = true;
  const built = [];
  const build = async (input) => {
    built.push(input.roads ? 'browser' : 'server');
    if (isRefused && !input.roads) throw new DownloadError('All OpenStreetMap servers failed. Try again in a few minutes.');
    return buildArea(input, fakeOsm());
  };
  const server = await startServer({ build, waitMs, ...options });
  t.after(() => server.stop());
  const admin = server.tokenOf({ id: 'admin', username: 'admin', role: 'admin' });
  const upload = async (id, code, body, { token = admin, headers = GZIP } = {}) => {
    const res = await fetch(`http://127.0.0.1:${server.port}/api/areas/${id}/roads/${code}`, { method: 'POST', headers: { ...headers, Authorization: `Bearer ${token}` }, body });
    return { status: res.status, body: await res.json() };
  };
  const borrow = (id, token = admin) => server.send('POST', `/areas/${id}/roads`, { token, body: {} });
  const view = async (id) => (await server.send('GET', '/areas', { token: admin })).body.find((area) => area.id === id);
  return { server, admin, built, upload, borrow, view, refuse: (value) => { isRefused = value; } };
}

async function registerHospital(server, admin) {
  const body = { name: 'Delhi Care', position: DELHI, specialties: ['general'], totalBeds: 10, ambulances: [DELHI], password: 'a long password', radiusKm: 1 };
  const { code } = (await server.send('POST', '/registrations', { body })).body;
  const [{ id }] = (await server.send('GET', '/registrations', { token: admin })).body;
  assert.equal((await server.send('POST', `/registrations/${id}/approve`, { token: admin, body: {} })).status, 200);
  return { area: server.repos.areas.list.at(-1), status: async () => (await server.send('POST', '/registrations/status', { body: { code } })).body.map };
}

test('the server is refused, so the browser of an admin brings the roads, and the hospital can work', async (t) => {
  const { server, admin, built, upload, borrow, view } = await refusedServer(t);
  const { area, status } = await registerHospital(server, admin);
  await until(() => area.serverRefused, 'the refusal');
  assert.equal((await status()).waitsForAdmin, true);
  assert.deepEqual([(await view(area.id)).waitsForAdmin, (await view(area.id)).isTaken], [true, false]);

  const { status: lent, body: loan } = await borrow(area.id);
  assert.equal(lent, 201);
  assert.deepEqual(loan.box, server.system.roadBoxOf(area));
  assert.equal(loan.query, roadQuery(loan.box), 'the same question as from the server');
  assert.deepEqual([(await status()).waitsForAdmin, (await view(area.id)).isTaken], [false, true]);
  assert.ok(!JSON.stringify(await view(area.id)).includes(loan.code));

  const answer = await upload(area.id, loan.code, gzipSync(JSON.stringify(await answerTo(loan.query))));
  assert.deepEqual([answer.status, answer.body.status, answer.body.serverRefused], [200, 'READY', false], JSON.stringify(answer.body));
  assert.ok(answer.body.roadCount > 50);
  assert.deepEqual([(await status()).status, (await status()).waitsForAdmin], ['READY', false]);
  assert.deepEqual(built, ['server', 'browser']);
  assert.equal((await server.manager.open(area.id)).id, area.id);
  assert.equal((await upload(area.id, loan.code, gzipSync('{}'))).status, 409, 'a code works once');
});

test('server and browser never build the same map at the same time', async (t) => {
  const { server, admin, built, upload, borrow, refuse } = await refusedServer(t, { waitMs: [40] });
  const { area } = await registerHospital(server, admin);
  await until(() => area.serverRefused && area.status === 'PENDING', 'the refusal');
  const loans = await until(async () => { const both = await Promise.all([borrow(area.id), borrow(area.id)]); return both.some(({ status }) => status === 201) && both; }, 'the loan');
  assert.deepEqual(loans.map(({ status }) => status).sort(), [201, 409], 'two windows');
  assert.equal(loans.find(({ status }) => status === 409).body.error.code, 'MAP_TAKEN');
  const before = built.length;
  refuse(false);
  server.system.queue.wake();
  await new Promise((resolve) => { setTimeout(resolve, 150); });
  assert.equal(built.length, before, 'the queue of the server leaves it alone');
  const { code, query } = loans.find(({ status }) => status === 201).body;
  const roads = gzipSync(JSON.stringify(await answerTo(query)));
  const twice = await Promise.all([upload(area.id, code, roads), upload(area.id, code, roads)]);
  assert.deepEqual(twice.map(({ status }) => status).sort(), [200, 409]);
  assert.deepEqual(built.slice(before), ['browser']);

  // The other way round: while the server builds, nobody can borrow the map, and an old code is worth nothing.
  Object.assign(area, { status: 'BUILDING', takenBy: null });
  assert.equal((await borrow(area.id)).body.error.code, 'MAP_TAKEN');
  assert.equal((await upload(area.id, code, roads)).status, 409);
});

test('a browser that gives up, or is closed, blocks the map only for a while', async (t) => {
  const { server, admin, upload, borrow } = await refusedServer(t);
  const { area } = await registerHospital(server, admin);
  await until(() => area.serverRefused, 'the refusal');
  const first = (await borrow(area.id)).body;
  assert.equal((await server.send('DELETE', `/areas/${area.id}/roads/${first.code}`, { token: admin })).status, 204);
  const second = (await borrow(area.id)).body;
  await server.send('DELETE', `/areas/${area.id}/roads/${first.code}`, { token: admin });
  assert.equal(area.takenBy, second.code, 'an old code ends no other loan');
  assert.ok(area.takenUntil - Date.now() > 4 * 60_000 && area.takenUntil - Date.now() <= 5 * 60_000);
  area.takenUntil = new Date(Date.now() - 1);
  const third = (await borrow(area.id)).body;
  assert.equal((await upload(area.id, second.code, gzipSync('{}'))).status, 409);

  // It leaves in the middle of the upload. The next one is not locked out.
  const startUpload = async () => {
    const socket = connect(server.port, '127.0.0.1');
    await once(socket, 'connect');
    const state = { socket, isRefused: false };
    socket.once('data', () => { state.isRefused = true; }); // an unfinished upload gets no answer, unless it is refused
    socket.write(`POST /api/areas/${area.id}/roads/${third.code} HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer ${admin}\r\nContent-Type: application/gzip\r\nContent-Length: 5000\r\n\r\nabc`);
    return state;
  };
  let unfinished = await startUpload();
  await until(async () => {
    // Our look below is an upload too. If it came first, the unfinished one was refused and has to start again.
    if (unfinished.isRefused) { unfinished.socket.destroy(); unfinished = await startUpload(); }
    return (await upload(area.id, third.code, '')).body.error.code === 'UPLOAD_BUSY';
  }, 'the upload');
  unfinished.socket.destroy();
  const roads = gzipSync(JSON.stringify(await answerTo(third.query)));
  await until(async () => (await upload(area.id, third.code, roads)).status === 200, 'the second upload');
});

test('wrong, foreign and too large data is refused, and the map goes on waiting', async (t) => {
  const { server, admin, upload, borrow } = await refusedServer(t);
  const { area } = await registerHospital(server, admin);
  await until(() => area.serverRefused, 'the refusal');
  const loan = async () => (await borrow(area.id)).body;
  const foreign = gzipSync(JSON.stringify(await answerTo(roadQuery(boxAround(MUMBAI, 1)))));
  for (const [body, pattern] of [[foreign, /not from this area/], [Buffer.from('no gzip'), /damaged/], [gzipSync('not json'), /damaged/], [gzipSync('[]'), /no answer/], [gzipSync(Buffer.alloc(60e6, ' ')), /too large/]]) {
    const { code } = await loan();
    const { status, body: answer } = await upload(area.id, code, body);
    assert.deepEqual([status, answer.error.code], [400, 'BAD_ROADS']);
    assert.match(answer.error.message, pattern);
    assert.deepEqual([area.status, area.serverRefused, area.takenBy], ['PENDING', true, null]);
  }
  const { code } = await loan();
  assert.equal((await upload(area.id, code, Buffer.alloc(8.5e6))).status, 413);
  assert.equal((await upload(area.id, code, JSON.stringify({ text: 'x'.repeat(30_000) }), { headers: { 'Content-Type': 'application/json' } })).status, 413, 'other kinds of data keep the small limit');
  assert.equal((await upload(area.id, code, '{}', { headers: { 'Content-Type': 'application/json' } })).status, 400);
  const elsewhere = await server.send('POST', '/registrations', { body: { name: 'x'.repeat(30_000) } });
  assert.equal(elsewhere.status, 413);
});

test('every kind of entry is checked', async () => {
  const good = { elements: [
    { type: 'node', id: 1, lat: DELHI[0], lon: DELHI[1] }, { type: 'way', id: 1, nodes: [1, 2], tags: { highway: 'primary' } },
    { type: 'relation', id: 1, tags: { type: 'restriction' }, members: [{ type: 'way', ref: 1, role: 'from' }] },
  ] };
  const read = (data) => readRoads(gzipSync(typeof data === 'string' ? data : JSON.stringify(data)), BOX);
  assert.deepEqual(await read(good), good);
  assert.equal((await read({ ...good, osm3s: { timestamp_osm_base: '2027-01-01T00:00:00Z', more: 1 } })).osm3s.timestamp_osm_base, '2027-01-01T00:00:00Z');
  const [node, way, relation] = good.elements;
  for (const bad of [
    null, 5, 'x', [], { ...node, type: 'area' }, { ...node, type: 'constructor' }, { ...node, id: '1' }, { ...node, id: 1.5 }, { ...node, lat: '28.6' }, { ...node, lat: null }, { ...node, lat: BOX.north + 0.001 }, { ...node, lon: BOX.west - 0.001 }, { ...node, tags: { name: 5 } },
    { ...way, nodes: 'x' }, { ...way, nodes: [1, '2'] }, { ...way, nodes: Array(2001).fill(1) }, { ...way, tags: undefined }, { ...way, tags: { highway: 'footway' } }, { ...way, tags: { highway: 'primary', name: 'x'.repeat(1001) } }, { ...way, tags: { highway: 'primary', name: { first: 'x' } } },
    { ...relation, members: null }, { ...relation, members: [null] }, { ...relation, members: [{ type: 'way', ref: 'x', role: 'from' }] }, { ...relation, tags: { type: 'route' } },
  ]) await assert.rejects(read({ elements: [...good.elements, bad] }), (error) => error instanceof UploadError && /entry 4/.test(error.message), JSON.stringify(bad)?.slice(0, 80));
  await assert.rejects(read({ elements: [], remark: 'timed out' }), /did not send all/);
  await assert.rejects(read('{"elements":[{"type":"node","id":1,"lat":1e999,"lon":77}]}'), UploadError);
});

test('the thread of the builder takes uploaded roads and says what kind of error it was', async () => {
  const input = { bbox: BOX, places: [DELHI] };
  const roads = gzipSync(JSON.stringify(await answerTo(roadQuery(BOX))));
  const nowhere = { servers: ['http://127.0.0.1:1'] };
  const [uploaded, downloaded] = [await buildInWorker({ ...input, roads }, nowhere), await buildArea(input, fakeOsm())];
  assert.deepEqual([uploaded.roadCount, uploaded.nodeCount, uploaded.nearest], [downloaded.roadCount, downloaded.nodeCount, downloaded.nearest]);
  await assert.rejects(buildInWorker({ ...input, roads: Buffer.from('x') }, nowhere), UploadError);
  await assert.rejects(buildInWorker(input, nowhere), DownloadError);
});

test('only an admin may borrow a map or bring roads, and nobody gets the map of the program', async (t) => {
  const { server, admin, upload, borrow, refuse } = await refusedServer(t);
  refuse(false);
  const delhi = await addArea(server, { name: 'First Hospital' });
  refuse(true);
  const { area: waiting } = await registerHospital(server, admin);
  await until(() => waiting.serverRefused, 'the refusal');
  const roads = gzipSync(JSON.stringify(await answerTo(roadQuery(BOX))));
  const { code } = (await borrow(waiting.id)).body;
  assert.ok(code);
  for (const token of Object.values(delhi.tokens)) {
    assert.equal((await borrow(waiting.id, token)).status, 403);
    assert.equal((await upload(waiting.id, code, roads, { token })).status, 403);
    assert.equal((await server.send('DELETE', `/areas/${waiting.id}/roads/${code}`, { token })).status, 403);
  }
  assert.equal((await upload(waiting.id, code, roads, { token: 'nobody' })).status, 401);
  assert.equal((await borrow('indiranagar')).status, 404);
  assert.equal((await borrow('f'.repeat(24))).status, 404);
  assert.equal((await borrow(delhi.id)).body.error.code, 'MAP_READY');
});

test('an older map: not during an open call, also not if the call comes meanwhile, and the old one works until the end', async (t) => {
  const { server, admin, upload, borrow, view, refuse } = await refusedServer(t);
  refuse(false);
  const delhi = await addArea(server, { name: 'Delhi Care' });
  refuse(true);
  const area = server.repos.areas.list.find(({ id }) => id === delhi.id);
  delete area.mapFormat;
  const fileBefore = area.graphFileId;
  server.system.queue.wake();
  await until(() => area.serverRefused, 'the refusal');
  assert.deepEqual([(await view(area.id)).isOutdated, (await view(area.id)).waitsForAdmin, area.status], [true, false, 'READY']);

  const call = () => server.send('POST', '/emergencies', { token: delhi.tokens.dispatcher, body: { type: 'accident', severity: 1, position: [DELHI[0] - 0.004, DELHI[1]] } });
  const cancel = (id) => server.send('POST', `/emergencies/${id}/cancel`, { token: delhi.tokens.dispatcher, body: { reason: 'not_needed' } });
  const first = (await call()).body;
  assert.equal((await borrow(area.id)).body.error.code, 'OPEN_CALL');
  await cancel(first.id);

  const loan = (await borrow(area.id)).body;
  const roads = gzipSync(JSON.stringify(await answerTo(loan.query)));
  const second = (await call()).body;
  const refused = await upload(area.id, loan.code, roads);
  assert.deepEqual([refused.status, refused.body.error.code], [409, 'OPEN_CALL']);
  assert.deepEqual([area.graphFileId, area.status, area.takenUntil], [fileBefore, 'READY', null]);
  assert.ok(server.manager.get(area.id).runner.getWorld().emergencies.some(({ id }) => id === second.id));
  await cancel(second.id);

  const again = (await borrow(area.id)).body;
  assert.equal((await upload(area.id, again.code, gzipSync('[]'))).status, 400);
  assert.deepEqual([area.graphFileId, area.status], [fileBefore, 'READY'], 'wrong data changes nothing');
  const last = (await borrow(area.id)).body;
  const done = await upload(area.id, last.code, roads);
  assert.deepEqual([done.status, done.body.isOutdated, area.mapFormat], [200, false, MAP_FORMAT]);
  assert.notEqual(area.graphFileId, fileBefore);
  assert.equal((await call()).status, 201);
  assert.equal((await server.send('GET', '/areas', { token: admin })).status, 200);
});

test('an own server is asked first, and its address stays secret', async () => {
  const own = 'https://maps.example/api/interpreter?key=secret';
  assert.deepEqual(serversWith(own), [own, ...SERVERS]);
  assert.deepEqual(serversWith(null), SERVERS);
  const [asked, warnings] = [[], []];
  const ask = async (server, options) => { asked.push(server); return asked.length === 1 ? new Response('', { status: 500 }) : fakeOsm().ask(server, options); };
  await downloadRoads(BOX, { ask, servers: serversWith(own), warn: (text) => warnings.push(text) });
  assert.deepEqual(asked, [own, SERVERS[0]]);
  assert.match(warnings[0], /^maps\.example failed/);
  const env = { MONGODB_URI: 'mongodb://127.0.0.1/x', JWT_SECRET: 'x'.repeat(40) };
  assert.equal(readConfig({ ...env, OVERPASS_URL: own }).overpassUrl, own);
  assert.equal(readConfig(env).overpassUrl, null);
  for (const wrong of ['http://maps.example/?key=secret', 'maps.example', 'file:///x']) assert.throws(() => readConfig({ ...env, OVERPASS_URL: wrong }), (error) => /OVERPASS_URL/.test(error.message) && !error.message.includes('secret'));
});
