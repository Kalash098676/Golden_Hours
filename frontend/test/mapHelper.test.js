// The browser of an admin downloads roads and sends them to our server.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { SERVERS } from '../../backend/src/areas/overpassServers.js';
import { cutTo, downloadRoads, pack } from '../src/maps/downloadRoads.js';
import { createMapHelper } from '../src/maps/mapHelper.js';
import viteConfig from '../vite.config.js';

const ROADS = { osm3s: { timestamp_osm_base: '2027-01-01T00:00:00Z', copyright: 'x' }, elements: [{ type: 'way', id: 1, nodes: [1, 2], tags: { highway: 'primary', name: 'महात्मा गांधी मार्ग' } }, { type: 'node', id: 1, lat: 1, lon: 1 }, { type: 'node', id: 2, lat: 3, lon: 1 }] };
const BOX = { south: 0, west: 0, north: 2, east: 2 };
const silent = () => {};

test('each server is asked once, and the next one helps if one fails', async () => {
  const [asked, told] = [[], []];
  const ask = async (server, { method, body }) => { asked.push([server, method, body.get('data')]); return asked.length === 1 ? new Response('', { status: 429 }) : Response.json(ROADS); };
  assert.deepEqual(await downloadRoads('the query', (text) => told.push(text), { ask }), ROADS);
  assert.deepEqual(asked, SERVERS.map((server) => [server, 'POST', 'the query']));
  assert.ok(told.some((text) => text.includes(new URL(SERVERS[1]).host)));
});

test('if all fail, each reason is named, and nobody is asked again', async () => {
  const answers = [new Response('', { status: 429 }), Response.json({ elements: [1], remark: 'timed out' }), new Response('<html>'), Response.json({ elements: [] })];
  let count = 0;
  const ask = async () => { count += 1; if (count > 4) throw new TypeError('Failed to fetch'); return answers[count - 1]; };
  await assert.rejects(downloadRoads('q', silent, { ask, servers: ['https://a.x', 'https://b.x', 'https://c.x', 'https://d.x', 'https://e.x'] }),
    (error) => error.isDownload && /a\.x: too many requests; b\.x: too busy; c\.x: an answer that cannot be read; d\.x: no roads here; e\.x: no connection/.test(error.message));
  assert.equal(count, 5);
});

test('points outside the box stay here, and the rest is sent compressed', async () => {
  const cut = cutTo(BOX, ROADS);
  assert.deepEqual(cut.elements.map(({ type, id }) => `${type} ${id}`), ['way 1', 'node 1']);
  const packed = await pack(cut);
  assert.equal(packed.type, 'application/gzip');
  assert.deepEqual(JSON.parse(gunzipSync(Buffer.from(await packed.arrayBuffer())).toString('utf8')), cut);
});

/** A helper whose server and download are made up. */
function setup({ fails = {} } = {}) {
  const calls = [];
  let time = 1e6;
  const api = {
    borrowMap: async (id) => { calls.push(`borrow ${id}`); if (fails.borrow) throw new Error(fails.borrow); return { code: `code-${id}`, box: BOX, query: 'q' }; },
    uploadRoads: async (id, code, blob) => { calls.push(`upload ${id} ${code} ${blob.type}`); if (fails.upload) throw new Error(fails.upload); return { roadCount: 1234 }; },
    giveMapBack: async (id, code) => { calls.push(`back ${id} ${code}`); },
  };
  const helper = createMapHelper(api, { now: () => time, download: async () => { calls.push('download'); if (fails.download) throw Object.assign(new Error('busy'), { isDownload: true }); return ROADS; } });
  const idle = async () => { while (helper.get().id) await new Promise((resolve) => { setTimeout(resolve, 5); }); };
  return { calls, helper, idle, fails, wait: (ms) => { time += ms; } };
}
const area = (id, more) => ({ id, name: id, status: 'PENDING', serverRefused: true, isTaken: false, isOutdated: false, ...more });

test('maps that our server could not download start by themselves, one after the other, and each only once', async () => {
  const { calls, helper, idle } = setup();
  const areas = [area('tried by the server now', { serverRefused: false }), area('taken', { isTaken: true }), area('ready', { status: 'READY' }), area('a'), area('b', { status: 'FAILED' }), area('old', { status: 'READY', isOutdated: true })];
  for (const id of ['a', 'b', 'old']) {
    helper.helpWith(areas);
    helper.helpWith(areas);
    helper.build(area('x')); // one at a time
    assert.equal(helper.get().id, id);
    await idle();
    assert.match(helper.get().done, new RegExp(`${id} is ready, with 1.?234 roads`));
  }
  helper.helpWith(areas);
  assert.equal(helper.get().id, null, 'nothing is repeated by itself');
  assert.deepEqual(calls.slice(0, 3), ['borrow a', 'download', 'upload a code-a application/gzip']);
  assert.equal(calls.length, 9);
});

test('a failure is told, the map is given back, and the servers get a rest', async () => {
  const { calls, helper, idle, fails, wait } = setup({ fails: { download: true } });
  await helper.build(area('a'));
  assert.match(helper.get().error, /^a: busy/);
  assert.deepEqual(calls, ['borrow a', 'download', 'back a code-a']);
  helper.helpWith([area('b')]);
  await helper.build(area('a'));
  assert.match(helper.get().error, /wait a minute/);
  assert.equal(calls.length, 3);
  wait(61_000);
  fails.download = false;
  fails.upload = 'A call is open';
  helper.helpWith([area('b')]);
  await idle();
  assert.match(helper.get().error, /^b: A call is open/);
  assert.equal(calls.at(-1), 'back b code-b');
  Object.assign(fails, { upload: null, borrow: 'taken' });
  await helper.build(area('c'));
  assert.equal(calls.at(-1), 'borrow c', 'nothing was borrowed, so nothing goes back');
});

test('the published pages may ask these servers', () => {
  const { plugins } = viteConfig({ mode: 'production' });
  const [{ attrs: { content } }] = plugins.flat().find(({ name }) => name === 'content-policy').transformIndexHtml();
  for (const server of SERVERS) assert.match(content, new RegExp(`connect-src [^;]*${new URL(server).origin.replaceAll('.', '\\.')}( |;|$)`));
});
