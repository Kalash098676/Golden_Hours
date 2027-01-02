import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchAddress, SEARCH_ORIGIN } from '../src/map/search.js';

test('an address is searched only when asked, at most once a second', async () => {
  const asked = [];
  let time = 1e6;
  const options = { now: () => time, ask: async (url) => { asked.push(new URL(url)); return Response.json([{ display_name: 'AIIMS, Delhi', lat: '28.5672', lon: '77.2100' }, { display_name: 'broken', lat: 'x', lon: '1' }]); } };
  await assert.rejects(searchAddress('  a ', options), /3 letters/);
  assert.deepEqual(await searchAddress('AIIMS Delhi', options), [{ name: 'AIIMS, Delhi', position: [28.5672, 77.21] }]);
  await assert.rejects(searchAddress('again', options), /wait/);
  time += 2000;
  await searchAddress('again', options);
  assert.equal(asked.length, 2);
  assert.equal(asked[0].origin, SEARCH_ORIGIN);
  assert.equal(asked[0].searchParams.get('q'), 'AIIMS Delhi');
});

test('a search that fails says what to do instead', async () => {
  let time = 2e6;
  const now = () => (time += 5000);
  await assert.rejects(searchAddress('Delhi', { now, ask: async () => { throw new TypeError('x'); } }), /Tap your place/);
  await assert.rejects(searchAddress('Delhi', { now, ask: async () => new Response('', { status: 429 }) }), /busy/);
});
