// Each answer has a number, and the log has one line of JSON for each change, failure and slow answer. All data is made up.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import express from 'express';
import { errorHandler, HttpError, notFound } from '../src/http/errors.js';
import { followRequests } from '../src/http/requestLog.js';
import { allowOrigins } from '../src/http/cors.js';

async function serve(t, { slowMs = 1000 } = {}) {
  const lines = [];
  const write = (text) => lines.push(JSON.parse(text));
  const app = express();
  app.use(followRequests({ write, slowMs }));
  app.use(allowOrigins(['http://site.test']));
  const router = express.Router();
  router.get('/ok/:id', (req, res) => res.json({}));
  router.get('/slow', (req, res) => setTimeout(() => res.json({}), 30));
  router.post('/change/:id', (req, res) => res.status(204).end());
  router.post('/refused/:id', () => { throw new HttpError(409, 'NO', 'No'); });
  router.get('/broken/:id', () => { throw new Error('secret detail'); });
  app.use('/api/things', router);
  app.use(notFound);
  app.use(errorHandler(() => {}, write));
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const ask = async (method, path, headers = {}) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/things${path}`, { method, headers });
    return { response, id: response.headers.get('x-request-id'), text: await response.text() };
  };
  return { ask, lines };
}

test('every answer has its own number, and a visitor cannot choose it', async (t) => {
  const { ask } = await serve(t);
  const [first, second] = [await ask('GET', '/ok/1', { 'X-Request-Id': 'evil\\nline' }), await ask('GET', '/ok/1')];
  assert.match(first.id, /^[0-9a-f]{8}$/);
  assert.notEqual(first.id, second.id);
  const other = await ask('GET', '/ok/1', { Origin: 'http://site.test' });
  assert.equal(other.response.headers.get('access-control-expose-headers'), 'X-Request-Id');
});

test('changes, failures and slow answers are written down, quiet reading is not', async (t) => {
  const { ask, lines } = await serve(t, { slowMs: 20 });
  await ask('GET', '/ok/1');
  assert.deepEqual(lines, []);
  const change = await ask('POST', '/change/patient-7');
  await ask('POST', '/refused/patient-7');
  await ask('GET', '/slow');
  assert.deepEqual(lines.map(({ event, method, route, status }) => [event, method, route, status]), [
    ['REQUEST', 'POST', '/api/things/change/:id', 204], ['REQUEST', 'POST', '/api/things/refused/:id', 409], ['REQUEST', 'GET', '/api/things/slow', 200],
  ]);
  assert.equal(lines[0].id, change.id);
  assert.ok(Number.isInteger(lines[0].ms) && !Number.isNaN(Date.parse(lines[0].at)));
  assert.ok(!JSON.stringify(lines).includes('patient-7'), 'addresses can hold secret codes, so only the pattern is kept');
});

test('an error has the same number in the answer, the header and the log, and its details only in the log', async (t) => {
  const { ask, lines } = await serve(t);
  const { id, text, response } = await ask('GET', '/broken/42');
  assert.equal(response.status, 500);
  assert.ok(text.includes(id) && !text.includes('secret detail'));
  const [failed, request] = lines;
  assert.deepEqual([failed.event, failed.level, failed.id, request.id, request.status], ['REQUEST FAILED', 'error', id, id, 500]);
  assert.match(failed.error, /secret detail/);
  assert.ok(!JSON.stringify(lines).includes('/42'));
});
