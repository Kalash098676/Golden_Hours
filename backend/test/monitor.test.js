import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createTokens } from '../src/auth/tokens.js';
import { readConfig } from '../src/config.js';
import { createWorld } from '../src/core/engine.js';
import { createApp } from '../src/http/app.js';
import { createErrorCounter, createMonitor, createSender, findProblems } from '../src/monitor.js';
import { squareGraph } from './helpers.js';

const graph = squareGraph();
const quiet = { world: createWorld(graph, { ambulances: [], hospitals: [] }), realOnly: true, databaseOk: true, savingLate: false, errors: 0 };
const keys = (changes) => [...findProblems({ ...quiet, ...changes }).keys()];

test('each problem is found, and calls only matter with real ambulances', () => {
  assert.deepEqual(keys({}), []);
  assert.deepEqual(keys({ databaseOk: false, savingLate: true, errors: 5 }), ['database', 'saving', 'errors']);
  const world = {
    simTime: 1000,
    emergencies: [{ status: 'WAITING', times: { created: 600 } }, { status: 'ON_SCENE', hospitalId: null, times: { created: 0 } }],
    ambulances: [{ mode: 'GPS', fresh: false, emergencyId: 'e' }, { mode: 'GPS', fresh: false, emergencyId: null }],
  };
  assert.deepEqual(keys({ world }), ['waiting', 'lost', 'hospital']);
  assert.deepEqual(keys({ world, realOnly: false }), []);
  assert.deepEqual(keys({ world: { ...world, simTime: 800, ambulances: world.ambulances.slice(1), emergencies: world.emergencies.slice(0, 1) } }), []);
});

test('a problem is told once, its end too, and a short hiccup stays quiet', async () => {
  const sent = [];
  let now = [];
  const monitor = createMonitor({ look: async () => new Map(now), send: async (text) => { sent.push(text); } });
  const check = async (...problems) => { now = problems; await monitor.check(); };
  await check(['a', 'A.']);
  await check();
  assert.deepEqual(sent, []);
  for (let i = 0; i < 4; i++) await check(['a', 'A.']);
  await check();
  assert.deepEqual(sent, ['Problem: A.', 'Solved: A.']);
});

test('an alert that could not be sent is tried again', async () => {
  const [sent, errors] = [[], []];
  let down = true;
  const monitor = createMonitor({
    look: async () => new Map(), onError: (text) => errors.push(text),
    send: async (text) => { if (down) throw new Error('the alert address does not answer'); sent.push(text); },
  });
  monitor.tell('one');
  monitor.tell('two');
  await monitor.check();
  assert.deepEqual([sent, errors.length], [[], 1]);
  down = false;
  await monitor.check();
  assert.deepEqual(sent, ['one', 'two']);
});

test('each chat gets its own format, and the secret address is never in an error', async () => {
  const asked = [];
  const ask = async (url, options) => { asked.push(options.body); return { ok: true }; };
  for (const url of ['https://hooks.slack.com/services/SECRET', 'https://discord.com/api/webhooks/SECRET', 'https://ntfy.sh/SECRET']) {
    await createSender(url, { ask, log() {} })('Hi');
  }
  assert.deepEqual(asked, ['{"text":"GoldenHour: Hi"}', '{"content":"GoldenHour: Hi"}', 'GoldenHour: Hi']);
  for (const fail of [async () => ({ ok: false, status: 404 }), async (url) => { throw new Error(url); }]) {
    await assert.rejects(createSender('https://x.example/SECRET', { ask: fail, log() {} })('Hi'), (error) => !error.message.includes('SECRET'));
  }
  await createSender(null, { ask: assert.fail, log() {} })('only in the log');
  const env = { MONGODB_URI: 'mongodb://localhost', JWT_SECRET: 'x'.repeat(40) };
  assert.equal(readConfig(env).alertUrl, null);
  assert.throws(() => readConfig({ ...env, ALERT_WEBHOOK_URL: 'http://x.example/SECRET' }), (error) => /ALERT_WEBHOOK_URL/.test(error.message) && !error.message.includes('SECRET'));
});

test('failed requests are counted for five minutes', () => {
  let now = 0;
  const counter = createErrorCounter(() => now);
  counter.add();
  now = 299_000;
  counter.add();
  assert.equal(counter.recent(), 2);
  now = 301_000;
  assert.equal(counter.recent(), 1);
});

test('a failed request gives a code that is in the log, and page errors are cut and limited', async (t) => {
  const lines = [];
  t.mock.method(console, 'error', (line) => lines.push(line));
  const [logged, failed] = [[], []];
  const server = createServer(createApp({
    graph, tokens: createTokens('x'.repeat(40)), allowedOrigins: [], pingDb: async () => {}, isSavingLate: () => true,
    onServerError: () => failed.push(1), logClientError: (entry) => logged.push(entry), users: { findByUsername: async () => { throw new Error('secret detail'); } },
  }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const post = (path, body) => fetch(`http://127.0.0.1:${server.address().port}/api${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  const answer = await post('/auth/login', { username: 'a', password: 'b' });
  const { error } = await answer.json();
  assert.equal(answer.status, 500);
  assert.ok(lines[0].includes(error.message.match(/code: (\w{8})$/)[1]) && !error.message.includes('secret'));
  assert.equal(failed.length, 1);

  assert.equal((await fetch(`http://127.0.0.1:${server.address().port}/api/health`)).status, 503, 'calls are not saved');
  assert.equal((await post('/client-errors', { message: 'x'.repeat(5000), page: { a: 1 } })).status, 204);
  assert.deepEqual(logged[0], { message: 'x'.repeat(300), page: '', source: '' });
  assert.equal((await post('/client-errors', { message: 'x', user: 'me' })).status, 400);
  await Promise.all(Array.from({ length: 30 }, () => post('/client-errors', { message: 'again' })));
  assert.equal(logged.length, 20);
});
