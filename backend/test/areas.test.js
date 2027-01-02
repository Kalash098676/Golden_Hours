// The maps of new hospitals: downloading, saving, and the queue that builds them.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { buildArea } from '../src/areas/buildArea.js';
import { buildInWorker } from '../src/areas/buildInWorker.js';
import { createBuildQueue, MOST_TRIES } from '../src/areas/buildQueue.js';
import { boxAround, isInArea } from '../src/areas/geometry.js';
import { AreaError, downloadRoads, roadQuery, USER_AGENT } from '../src/areas/osm.js';
import { distanceMeters } from '../src/core/geo.js';
import { createGraph } from '../src/core/routing/graph.js';
import { DELHI, fakeOsm, MUMBAI } from './fakeOsm.js';
import { memoryAreas, memoryGraphs } from './memoryAreas.js';

const quiet = { warn() {} };

test('the box around a place has the chosen radius in every direction', () => {
  for (const centre of [DELHI, MUMBAI, [60, 10]]) {
    const { south, west, north, east } = boxAround(centre, 3);
    for (const edge of [[south, centre[1]], [north, centre[1]], [centre[0], west], [centre[0], east]]) assert.ok(Math.abs(distanceMeters(centre, edge) - 3000) < 15);
  }
  const area = { centre: DELHI, radiusKm: 1, bbox: boxAround(DELHI, 1) };
  assert.equal(isInArea(area, [DELHI[0] + 0.0085, DELHI[1]]), true);
  assert.equal(isInArea(area, [area.bbox.north, area.bbox.east]), false, 'the corner of the box is outside the circle');
  assert.equal(isInArea({ bbox: area.bbox }, [area.bbox.north, area.bbox.east]), true);
});

test('roads are asked for the chosen box, with a clear name, and the next server helps if one fails', async () => {
  const osm = fakeOsm();
  const warnings = [];
  let first = true;
  const ask = (...args) => { if (first) { first = false; return Promise.resolve(new Response('busy', { status: 429 })); } return osm.ask(...args); };
  const bbox = boxAround(DELHI, 1);
  await downloadRoads(bbox, { ask, warn: (text) => warnings.push(text) });
  assert.match(warnings[0], /429/);
  assert.equal(osm.asked[0].headers['User-Agent'], USER_AGENT);
  assert.ok(USER_AGENT.length > 10 && !USER_AGENT.includes('@'));
  assert.deepEqual(osm.asked[0].box, [bbox.south, bbox.west, bbox.north, bbox.east]);
  assert.ok(roadQuery(bbox).includes('residential'));
});

test('no roads is final, a busy server is not', async () => {
  const answer = (body) => ({ ...quiet, ask: async () => Response.json(body) });
  await assert.rejects(downloadRoads(boxAround([0, 0], 1), answer({ elements: [] })), AreaError);
  await assert.rejects(downloadRoads(boxAround(DELHI, 1), answer({ elements: [], remark: 'runtime error: timed out' })), (error) => !(error instanceof AreaError) && /Try again/.test(error.message));
});

test('a map is built for any place, with what is near its roads', async () => {
  const graphs = memoryGraphs();
  const result = await buildArea({ bbox: boxAround(MUMBAI, 1), places: [MUMBAI, [20, 73]] }, fakeOsm());
  assert.ok(result.signals.length > 3 && result.roadCount > 50);
  assert.ok(result.nearest[0].meters < 200 && result.nearest[1].meters > 50_000);
  const graph = createGraph(await graphs.load(await graphs.save('x', result.file)));
  assert.equal(graph.nodes.size, result.nodeCount);
  assert.ok(graph.nodes.has(result.nearest[0].nodeId));
  assert.equal(graph.edges.size, result.roadCount * 2, 'every street of this town goes both ways');
});

test('without signals in OpenStreetMap none are invented', async () => {
  const { signals, nodeCount } = await buildArea({ bbox: boxAround(DELHI, 1), places: [] }, fakeOsm({ signals: false }));
  assert.deepEqual(signals, []);
  assert.ok(nodeCount > 20);
});

test('the builder works in a thread of its own, and reports its errors', async (t) => {
  const osm = fakeOsm();
  let works = true;
  const server = createServer(async (req, res) => {
    let text = '';
    for await (const part of req) text += part;
    const answer = works ? await osm.ask('', { headers: req.headers, body: new URLSearchParams(text) }) : Response.json({ elements: [] });
    res.end(await answer.text());
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  t.after(() => server.close());
  const options = { servers: [`http://127.0.0.1:${server.address().port}`] };
  const input = { bbox: boxAround(DELHI, 1), places: [DELHI] };
  const { file, nearest, signals } = await buildInWorker(input, options);
  assert.ok(Buffer.isBuffer(file) && nearest[0].nodeId && signals.length > 0);
  works = false;
  await assert.rejects(buildInWorker(input, options), AreaError);
});

const settled = async () => ({ graphFileId: 'file' });
async function until(check) {
  for (let i = 0; i < 300 && !check(); i++) await new Promise((resolve) => { setTimeout(resolve, 10); });
  assert.ok(check(), 'it never happened');
}

test('maps are built one at a time, and a failed one is tried again', async () => {
  const areas = memoryAreas();
  for (const id of ['a', 'b']) await areas.create({ id, bbox: {} });
  let running = 0;
  let calls = 0;
  const queue = createBuildQueue({
    areas, settle: settled, waitMs: [20], onError() {},
    async build() {
      calls += 1;
      const failsNow = calls === 1;
      running += 1;
      assert.equal(running, 1);
      await new Promise((resolve) => { setTimeout(resolve, 15); });
      running -= 1;
      if (failsNow) throw new Error('busy');
      return { nodeCount: 4, roadCount: 3, signals: [] };
    },
  });
  await queue.start();
  await until(() => areas.list.every(({ status }) => status === 'READY'));
  assert.equal(calls, 3);
  assert.deepEqual(areas.list.map(({ error, roadCount, signalCount, graphFileId }) => [error, roadCount, signalCount, graphFileId]), Array(2).fill([null, 3, 0, 'file']));
  queue.stop();
});

test('after too many tries, or an error that stays, a map has failed with its reason', async () => {
  const areas = memoryAreas();
  await areas.create({ id: 'busy', bbox: {} });
  await areas.create({ id: 'sea', bbox: { sea: true } });
  const tries = { busy: 0, sea: 0 };
  const queue = createBuildQueue({ areas, settle: settled, waitMs: [1], onError() {}, build: async ({ bbox: { sea } }) => {
    tries[sea ? 'sea' : 'busy'] += 1;
    throw sea ? new AreaError('OpenStreetMap has no roads here.') : new Error('busy');
  } });
  queue.wake();
  await until(() => areas.list.every(({ status }) => status === 'FAILED'));
  assert.deepEqual(tries, { busy: MOST_TRIES, sea: 1 });
  assert.equal(areas.list[1].error, 'OpenStreetMap has no roads here.');
  queue.stop();
});

test('a map that was being built when the server stopped starts again', async () => {
  const areas = memoryAreas([{ id: 'a', status: 'BUILDING', bbox: {}, tries: 0 }]);
  const queue = createBuildQueue({ areas, settle: settled, build: async () => ({ nodeCount: 1, roadCount: 1, signals: [] }) });
  await queue.start();
  await until(() => areas.list[0].status === 'READY');
  queue.stop();
});

test('a server that refuses the connection is named with its reason', async () => {
  const warnings = [];
  const ask = async () => { throw new TypeError('fetch failed', { cause: Object.assign(new Error('connect'), { code: 'ECONNREFUSED' }) }); };
  await assert.rejects(downloadRoads(boxAround(DELHI, 1), { ask, warn: (text) => warnings.push(text) }));
  assert.match(warnings[0], /fetch failed \(ECONNREFUSED\)/);
});

test('another computer can build what waits or has failed, and each map only once', async () => {
  const areas = memoryAreas([
    { id: 'late', status: 'PENDING', nextTryAt: new Date(Date.now() + 3600_000), bbox: {}, tries: 3 }, { id: 'failed', status: 'FAILED', bbox: {}, tries: 5 },
    { id: 'taken', status: 'BUILDING', bbox: {} }, { id: 'ready', status: 'READY', bbox: {}, mapFormat: 99 }, { id: 'sea', status: 'FAILED', bbox: { sea: true }, tries: 1 },
  ]);
  const queue = createBuildQueue({ areas, settle: settled, onError() {}, build: async ({ bbox }) => { if (bbox.sea) throw new AreaError('no roads'); return { nodeCount: 1, roadCount: 1, signals: [] }; } });
  assert.deepEqual((await queue.buildWaiting()).map(({ id, status }) => [id, status]), [['late', 'READY'], ['failed', 'READY'], ['sea', 'FAILED']]);
  assert.equal(areas.list[2].status, 'BUILDING');
});

test('a try that fails does not undo a map that another computer has built meanwhile', async () => {
  const areas = memoryAreas([{ id: 'a', status: 'PENDING', nextTryAt: new Date(0), bbox: {}, tries: 0 }]);
  const queue = createBuildQueue({ areas, settle: settled, onError() {}, async build() { await areas.update('a', { status: 'READY', mapFormat: 99 }); throw new Error('busy'); } });
  await queue.wake();
  assert.equal(areas.list[0].status, 'READY');
  queue.stop();
});
