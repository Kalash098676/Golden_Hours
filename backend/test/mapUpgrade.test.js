// The roads just outside a service area, and maps that an older version has built.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { buildArea } from '../src/areas/buildArea.js';
import { boxAround, isInArea } from '../src/areas/geometry.js';
import { roadQuery } from '../src/areas/osm.js';
import { MAP_FORMAT } from '../src/areas/mapFormat.js';
import { distanceMeters } from '../src/core/geo.js';
import { createGraph, findNearestNode } from '../src/core/routing/graph.js';
import { astar } from '../src/core/routing/search.js';
import { DELHI, fakeOsm } from './fakeOsm.js';
import { memoryGraphs } from './memoryAreas.js';
import { addArea, startServer, until } from './multiServer.js';

const BOX = boxAround(DELHI, 1);
const load = async (result) => { const graphs = memoryGraphs(); return graphs.load(await graphs.save('x', result.file)); };

test('a short road just outside the service area is on the map, so there is no long detour', async () => {
  // Two places at the northern edge. The direct road between them bends a little out of the box, and inside there is only a long way round.
  const [lat, lon] = [BOX.north - 0.0005, DELHI[1]];
  const node = (id, a, b) => ({ type: 'node', id, lat: a, lon: b });
  const way = (id, nodes) => ({ type: 'way', id, nodes, tags: { highway: 'residential' } });
  const elements = [
    node(1, lat, lon - 0.002), node(2, lat + 0.002, lon), node(3, lat, lon + 0.002), node(4, lat - 0.012, lon - 0.002), node(5, lat - 0.012, lon + 0.002),
    way(1, [1, 2]), way(2, [2, 3]), way(3, [1, 4]), way(4, [4, 5]), way(5, [5, 3]),
  ];
  const ask = async () => Response.json({ elements });
  const meters = async (marginKm) => astar(createGraph(await load(await buildArea({ bbox: BOX, marginKm, places: [] }, { ask }))), '1', '3').meters;
  assert.ok(await meters(0) > 2500, 'the detour of before');
  assert.ok(await meters(1) < 700, 'the real way');
});

test('roads are asked for with the margin, together with the turn rules', async () => {
  const osm = fakeOsm();
  const result = await buildArea({ bbox: BOX, marginKm: 1, places: [DELHI] }, osm);
  const [south, west, north, east] = osm.asked[0].box;
  for (const [from, to] of [[[BOX.south, 77], [south, 77]], [[BOX.north, 77], [north, 77]], [[28.6, BOX.west], [28.6, west]], [[28.6, BOX.east], [28.6, east]]]) assert.ok(Math.abs(distanceMeters(from, to) - 1000) < 15);
  assert.match(roadQuery(BOX), /rel.*"type"="restriction"/s);
  assert.ok(result.turnRules.used === 0 && result.roadCount > 200);
});

test('the service area stays as it was: nobody is fetched and nothing starts in the margin', async (t) => {
  const server = await startServer({ config: { areaMarginKm: 1 } });
  t.after(() => server.stop());
  const delhi = await addArea(server, { name: 'Delhi Care' });
  const admin = server.tokenOf({ id: 'admin', username: 'admin', role: 'admin' });
  const area = await server.repos.areas.findById(delhi.id);
  assert.deepEqual(area.bbox, BOX);
  const north = (km) => [DELHI[0] + km / 111.195, DELHI[1]];
  const margin = north(1.6);
  const { graph } = await server.manager.open(delhi.id);
  assert.ok(findNearestNode(graph, margin).distance < 200, 'there are roads on the map');
  const corner = [BOX.north - 0.0005, BOX.east - 0.0005];
  assert.equal(isInArea(area, corner), false);
  const body = { type: 'other', severity: 2 };
  for (const [method, path, token, position, wanted] of [
    ['POST', '/emergencies', delhi.tokens.dispatcher, margin, 400], ['POST', '/emergencies', delhi.tokens.dispatcher, north(0.5), 201], ['POST', '/emergencies', delhi.tokens.dispatcher, corner, 201],
    ['POST', '/ambulances', admin, margin, 400], ['POST', '/ambulances', admin, corner, 400], ['POST', '/ambulances', admin, north(0.5), 201],
    ['POST', '/hospital/ambulances', delhi.tokens.hospital, margin, 400], ['POST', '/hospital/ambulances', delhi.tokens.hospital, corner, 400],
  ]) {
    const { status, body: answer } = await server.send(method, path, { token, area: delhi.id, body: { position, ...(path === '/emergencies' ? body : path === '/ambulances' && { code: 'AMB-77' }) } });
    assert.equal(status, wanted, `${path} ${position} ${JSON.stringify(answer)}`);
    if (wanted === 400) assert.equal(answer.error.code, 'OUTSIDE_AREA');
  }
  const { code } = (await server.send('POST', '/hospital/booking', { token: delhi.tokens.hospital, body: {} })).body;
  const answers = { unconscious: false, notBreathing: false, chestPain: false, heavyBleeding: false };
  const booked = await server.send('POST', '/booking', { body: { code, position: margin, phone: '9000000000', type: 'other', requestKey: 'x'.repeat(20), answers } });
  assert.deepEqual([booked.status, booked.body.error.code], [400, 'OUTSIDE_AREA']);
  const { body: network } = await server.send('GET', '/network', { token: delhi.tokens.dispatcher });
  assert.deepEqual(network.box, BOX, 'the border on the map is the one of the service area');
});

/** A server whose area was built by the version before this one, without the turn rules. */
async function withOldMap(t, { osm = fakeOsm(), ...options } = {}) {
  let blocked = false;
  const build = async (input) => { if (blocked) throw new Error('busy'); return buildArea(input, osm); };
  const server = await startServer({ build, osm, ...options });
  t.after(() => server.stop());
  const delhi = await addArea(server, { name: 'Delhi Care' });
  const { areas, graphs } = server.repos;
  const area = areas.list.find(({ id }) => id === delhi.id);
  const { bannedTurns, turnRules, ...old } = await graphs.load(area.graphFileId);
  area.graphFileId = await graphs.save(delhi.id, gzipSync(JSON.stringify(old)));
  delete area.mapFormat;
  return { server, delhi, area, osm, fileBefore: area.graphFileId, block: (value) => { blocked = value; } };
}
const callIn = (server, { tokens, centre }) => server.send('POST', '/emergencies', { token: tokens.dispatcher, body: { type: 'accident', severity: 1, position: [centre[0] - 0.004, centre[1]] } });

test('a new map carries its version', async (t) => {
  const server = await startServer();
  t.after(() => server.stop());
  const { id } = await addArea(server, { name: 'Delhi Care' });
  assert.equal((await server.repos.areas.findById(id)).mapFormat, MAP_FORMAT);
});

test('an older map is built again in the background, and the area stays open meanwhile', async (t) => {
  const { server, delhi, area, fileBefore } = await withOldMap(t);
  const own = server.repos.of(delhi.id);
  const counts = async () => [(await own.hospitals.listActive()).length, (await own.ambulances.listActive()).length, own.emergencies.calls.size];
  const signal = (await own.signals.list())[0];
  await own.signals.setTimings(signal.junctionId, { green: [44, 33], yellow: 4, allRed: 2 });
  const before = await counts();
  const page = await server.listen(delhi.tokens.dispatcher);
  const old = server.manager.get(delhi.id);
  const statuses = new Set();
  server.system.queue.wake();
  await until(async () => { const { status, body } = await server.send('GET', '/area', { token: delhi.tokens.dispatcher }); statuses.add(`${status} ${body.status}`); return area.mapFormat === MAP_FORMAT; }, 'the new map');
  assert.deepEqual([...statuses], ['200 READY']);
  assert.notEqual(area.graphFileId, fileBefore);
  const fresh = await until(() => { const now = server.manager.get(delhi.id); return now && now !== old && now; }, 'the new start');
  assert.ok(fresh.graph.nodes.size > 20);
  await until(() => page.of('area.changed').length === 1 && page.of('snapshot').length === 2, 'the page hears of it');
  assert.deepEqual(await counts(), before, 'nothing was deleted');
  assert.deepEqual((await own.signals.list()).find(({ junctionId }) => junctionId === signal.junctionId).timings, { green: [44, 33], yellow: 4, allRed: 2 }, 'timings that an admin chose stay');
  assert.equal((await callIn(server, delhi)).status, 201);
});

test('an older map is never replaced during an open call, also not if the call comes while it is being built', async (t) => {
  let goOn;
  const osm = fakeOsm();
  const { server, delhi, area, fileBefore } = await withOldMap(t, { renewAgainMs: 40 });
  const asked = server.osm.asked.length;
  const { body: call } = await callIn(server, delhi);
  server.system.queue.wake();
  await new Promise((resolve) => { setTimeout(resolve, 200); });
  assert.deepEqual([area.graphFileId, server.osm.asked.length], [fileBefore, asked], 'it does not even start');
  const close = (id) => server.send('POST', `/emergencies/${id}/cancel`, { token: delhi.tokens.dispatcher, body: { reason: 'not_needed' } });
  // The next download hangs until a second call is open.
  const { ask } = server.osm;
  server.osm.ask = async (...args) => { await new Promise((resolve) => { goOn = resolve; }); return ask(...args); };
  assert.ok((await close(call.id)).status < 300);
  await until(() => goOn, 'the download');
  const { body: second } = await callIn(server, delhi);
  server.osm.ask = osm.ask;
  goOn();
  await new Promise((resolve) => { setTimeout(resolve, 200); });
  assert.deepEqual([area.graphFileId, area.status], [fileBefore, 'READY']);
  assert.ok(server.manager.get(delhi.id).runner.getWorld().emergencies.some(({ id }) => id === second.id));
  await close(second.id);
  await until(() => area.mapFormat === MAP_FORMAT, 'the new map after the calls');
});

test('if the new map cannot be built, the old one goes on and it is tried again later', async (t) => {
  const { server, delhi, area, fileBefore, block } = await withOldMap(t, { renewAgainMs: 40 });
  block(true);
  server.system.queue.wake();
  await until(() => area.renewError, 'the failure');
  assert.deepEqual([area.status, area.graphFileId], ['READY', fileBefore]);
  assert.equal((await server.send('GET', '/ambulances', { token: delhi.tokens.dispatcher })).status, 200);
  const admin = server.tokenOf({ id: 'admin', username: 'admin', role: 'admin' });
  assert.match((await server.send('GET', '/areas', { token: admin })).body.find(({ id }) => id === delhi.id).renewError, /busy/);
  block(false);
  await until(() => area.mapFormat === MAP_FORMAT, 'the second try');
  assert.equal(area.renewError, null);
});

test('a stop in the middle of a change leaves an area that can start', async (t) => {
  const { server, delhi } = await withOldMap(t);
  await server.manager.closeIdle();
  // The places were saved for a new map already, but the area still has the old one.
  const own = server.repos.of(delhi.id);
  await own.hospitals.update(delhi.hospital.id, { nodeId: 'only in the new map' });
  await own.ambulances.update(delhi.ambulances[0].id, { homeNodeId: 'also new' });
  await server.stop();
  const second = await startServer({ kept: server.kept, build: () => new Promise(() => {}) });
  t.after(() => second.stop());
  const { status, body } = await second.send('GET', '/ambulances', { token: delhi.tokens.dispatcher });
  assert.deepEqual([status, body.length], [200, 2]);
});

test('turn rules and private roads of a town are on the map of its hospital', async (t) => {
  const osm = fakeOsm({ more: ({ rows, columns, idOf }) => rows.slice(1, -1).map((row) => ({
    type: 'relation', id: row, tags: { type: 'restriction', restriction: 'no_u_turn' },
    members: [{ type: 'way', ref: row, role: 'from' }, { type: 'node', ref: idOf(row, columns[3]), role: 'via' }, { type: 'way', ref: row, role: 'to' }],
  })) });
  const server = await startServer({ osm });
  t.after(() => server.stop());
  const { id } = await addArea(server, { name: 'Delhi Care' });
  const area = await server.repos.areas.findById(id);
  assert.ok(area.turnRules.used > 3, JSON.stringify(area.turnRules));
});
