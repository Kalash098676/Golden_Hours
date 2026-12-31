// How does the server do with ten times the ambulances of a pilot? Needs no database and saves nothing.
//   node scripts/loadTest.js [ambulances] [seconds] [milliseconds per save]
// The real server code runs in its own process, with real ambulances and a slow storage in memory. This process
// plays the phones and the dispatchers. Every place and every call is made up. The ambulances hardly move, so it
// says nothing about roads or driving times, and this computer is not the one that would be rented.

import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import WebSocket from 'ws';
import { createSessions } from '../src/auth/sessions.js';
import { createTokens } from '../src/auth/tokens.js';
import { atRealTime, createWorld } from '../src/core/engine.js';
import { startingFleet } from '../src/core/restore.js';
import { createApp } from '../src/http/app.js';
import { loadGraph, readDataFile } from '../src/loadGraph.js';
import { createRealClock } from '../src/sim/realClock.js';
import { createRecorder } from '../src/sim/recorder.js';
import { createSimRunner } from '../src/sim/simRunner.js';
import { createHub } from '../src/ws/hub.js';
import { eventMessage, snapshotMessage, stateMessage } from '../src/ws/messages.js';

const ORIGIN = 'http://load.test';
const DISPATCHERS = 20;
const SEND_EVERY_MS = 2000; // like the page of the driver
const [ambulanceCount, seconds, saveMs] = [100, 40, 50].map((standard, i) => Number(process.argv[2 + i] ?? standard));

/** A place on the map for number i, always the same one. */
const placeOf = (nodes, i) => nodes[(i * 7919) % nodes.length];

async function serve() {
  const graph = await loadGraph();
  const nodes = [...graph.nodes.values()];
  const { hospitals } = await readDataFile('hospitals.json');
  const fleet = Array.from({ length: ambulanceCount }, (_, i) => ({ id: `a${i}`, code: `LOAD-${i}`, homeNodeId: placeOf(nodes, i).id, hospitalId: 'h0', duty: 'NEW', mode: null }));
  const homes = hospitals.map(({ name }, i) => ({ id: `h${i}`, name, nodeId: placeOf(nodes, i + 5000).id, specialties: ['general', 'trauma', 'cardiac'], totalBeds: 500, freeBeds: 500 }));
  const saved = new Map();
  const recorder = createRecorder({ save: async (item) => { await new Promise((resolve) => setTimeout(resolve, saveMs)); saved.set(item.id, item); } });
  const tokens = createTokens(randomBytes(32).toString('hex'));
  const sessions = createSessions({ tokens });
  let [hub, lastId] = [null, 0];
  const snapshot = () => snapshotMessage(graph, runner.getWorld(), runner.getSettings());
  const runner = createSimRunner({
    graph, realOnly: true, clock: createRealClock(),
    world: atRealTime(createWorld(graph, { ambulances: startingFleet(fleet, true), hospitals: homes }), Date.now() / 1000).world,
    onState: (world) => hub.broadcast(stateMessage(graph, world, runner.getSettings())),
    onEvents(events) {
      for (const event of events) {
        if (event.type === 'EMERGENCY_UPDATED') recorder.record(event.emergency);
        hub.broadcast(event.type === 'FLEET_CHANGED' ? snapshot() : eventMessage(graph, event, runner.getWorld()));
      }
    },
    onError(error) { throw error; },
    onProblem(problem) { throw problem.error ?? problem; },
  });
  const server = createServer(createApp({
    requestLog: { write() {} }, // its lines would hide the result
    graph, runner, sessions, realOnly: true, allowedOrigins: [ORIGIN], pingDb: async () => {}, isSavingLate: () => recorder.isLate(3000),
    waitUntilSaved: (id) => recorder.waitUntilSaved(id),
    ambulances: { listActive: async () => fleet, update: async () => {} },
    hospitals: { listActive: async () => homes },
    emergencies: { newId: () => (++lastId).toString(16).padStart(24, '0'), findByRequestKey: async (key) => [...saved.values()].find(({ requestKey }) => requestKey === key) ?? null },
  }));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  hub = createHub({ server, allowedOrigins: [ORIGIN], verifyToken: sessions.verify, getSnapshot: snapshot, getRaceMessages: () => [] });
  runner.start();
  const delay = monitorEventLoopDelay({ resolution: 10 });
  const sign = (id, role, more) => tokens.sign({ id, username: id, role, ...more });
  process.send({
    port: server.address().port,
    places: fleet.map(({ homeNodeId }) => { const { lat, lon } = graph.nodes.get(homeNodeId); return [lat, lon]; }),
    calls: Array.from({ length: 200 }, (_, i) => { const { lat, lon } = placeOf(nodes, i + 9000); return [lat, lon]; }),
    drivers: fleet.map(({ id }) => sign(`driver-${id}`, 'driver', { ambulanceId: id })),
    dispatchers: Array.from({ length: DISPATCHERS }, (_, i) => sign(`desk${i}`, 'dispatcher')),
  });
  let cpu;
  process.on('message', (message) => {
    if (message === 'begin') { delay.enable(); cpu = [process.cpuUsage(), performance.now()]; return; }
    const { user, system } = process.cpuUsage(cpu[0]);
    const world = runner.getWorld();
    process.send({
      cpuPercent: Math.round((user + system) / 10 / (performance.now() - cpu[1])),
      loopP99: delay.percentile(99) / 1e6 - 10, loopMax: delay.max / 1e6 - 10, memoryMb: Math.round(process.memoryUsage().rss / 1e6),
      calls: world.emergencies.length, saved: saved.size, stuck: world.emergencies.filter(({ stuck }) => stuck).length,
      assignedAfter: world.emergencies.filter(({ times }) => times.assigned).map(({ times }) => (times.assigned - times.created) * 1000),
      ambulancesUsed: new Set(world.emergencies.map(({ ambulanceId }) => ambulanceId).filter(Boolean)).size,
      lost: world.ambulances.filter(({ mode, fresh }) => mode !== 'GPS' || fresh === false).length,
    }, () => process.exit());
  });
}

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const at = (sorted, part) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * part))] ?? NaN;
function show(name, times) {
  const sorted = [...times].sort((a, b) => a - b);
  console.log(`${name.padEnd(34)} median ${at(sorted, 0.5).toFixed(0).padStart(5)} ms   99% ${at(sorted, 0.99).toFixed(0).padStart(5)} ms   longest ${at(sorted, 1).toFixed(0).padStart(5)} ms   (${sorted.length})`);
}

async function play() {
  const child = fork(process.argv[1], process.argv.slice(2), { env: { ...process.env, LOAD_TEST_SERVER: '1' } });
  child.on('exit', (code) => { if (code) { console.error('The server stopped.'); process.exit(1); } });
  const [{ port, places, calls, drivers, dispatchers }] = await once(child, 'message');
  const [sent, called, gaps, answers] = [[], [], [], {}];
  let bytes = 0;
  const ask = async (token, path, body, times) => {
    const start = performance.now();
    const response = await fetch(`http://127.0.0.1:${port}/api${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } });
    const text = await response.text();
    times?.push(performance.now() - start);
    answers[`${path} ${response.status}`] = (answers[`${path} ${response.status}`] ?? 0) + 1;
    return { status: response.status, body: text && JSON.parse(text) };
  };
  const share = (i, sequence, times) => {
    const now = Date.now();
    const [lat, lon] = places[i];
    return ask(drivers[i], '/driver/location', { mode: 'GPS', position: [lat + (sequence % 2) * 0.00002, lon], accuracy: 8, sequence, capturedAt: now, sentAt: now }, times);
  };
  for (const token of drivers) await ask(token, '/driver/confirm', {});
  for (let i = 0; i < drivers.length; i++) await share(i, 1); // a phone shares its place before it starts work
  for (const token of drivers) await ask(token, '/driver/duty', { onDuty: true });

  const sockets = [];
  const heard = new Set();
  const connect = async (token, i) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: ORIGIN });
    let last = null;
    socket.on('open', () => socket.send(JSON.stringify({ type: 'auth', payload: { token } })));
    socket.on('error', (error) => console.error(error.message));
    socket.on('message', (data) => {
      if (i < drivers.length) return;
      heard.add(i);
      bytes += data.length;
      if (!data.subarray(0, 20).includes('"state"')) return;
      const now = performance.now();
      if (last !== null) gaps.push(now - last);
      last = now;
    });
    sockets.push(socket);
    await once(socket, 'message'); // the answer to the login
  };
  // In small groups: only 50 sockets of one address may wait for their login at once, and here all have the same one.
  const everybody = [...drivers, ...dispatchers];
  for (let i = 0; i < everybody.length; i += 20) await Promise.all(everybody.slice(i, i + 20).map((token, k) => connect(token, i + k)));
  await wait(1000);
  gaps.length = bytes = 0;
  heard.clear();
  child.send('begin');

  const until = performance.now() + seconds * 1000;
  const phones = drivers.map(async (_, i) => {
    await wait((i / drivers.length) * SEND_EVERY_MS);
    for (let sequence = 2; performance.now() < until; sequence++) {
      const next = performance.now() + SEND_EVERY_MS;
      await share(i, sequence, sent);
      await wait(next - performance.now());
    }
  });
  const wanted = Math.min(50, ambulanceCount);
  const seenIds = new Set();
  const desk = Array.from({ length: wanted }, async (_, i) => {
    await wait((i / wanted) * seconds * 800);
    const body = { type: 'other', severity: 1 + (i % 3), position: calls[i], requestKey: `load-test-call-${String(i).padStart(4, '0')}`, evenIfNearby: true };
    // Every request arrives twice, as after a bad connection.
    for (const answer of await Promise.all([ask(dispatchers[i % DISPATCHERS], '/emergencies', body, called), ask(dispatchers[i % DISPATCHERS], '/emergencies', body)])) {
      if (answer.body?.id) seenIds.add(answer.body.id);
      if (answer.body?.saved === false) answers['not saved within 3 s'] = (answers['not saved within 3 s'] ?? 0) + 1;
    }
  });
  await Promise.all([...phones, ...desk]);
  child.send('end');
  const [result] = await once(child, 'message');
  sockets.forEach((socket) => socket.terminate());

  console.log(`${ambulanceCount} ambulances, ${DISPATCHERS} dispatchers, ${wanted} calls each sent twice, ${seconds} s, ${saveMs} ms per save`);
  show('Place of a phone, answered after', sent);
  show('New call, answered when saved', called);
  show('New call, ambulance chosen after', result.assignedAfter);
  show('Between two updates of a map', gaps);
  console.log(`Server: ${result.cpuPercent}% of one processor, ${result.memoryMb} MB, blocked for ${result.loopP99.toFixed(0)} ms (99%), ${result.loopMax.toFixed(0)} ms (longest). One dispatcher receives ${(bytes / DISPATCHERS / seconds / 1000).toFixed(0)} kB/s.`);
  console.log(`Calls: ${result.calls}, saved ${result.saved}, stuck ${result.stuck}, ambulances used ${result.ambulancesUsed}, phones lost ${result.lost}. Answers: ${JSON.stringify(answers)}`);
  assert.equal(heard.size, DISPATCHERS, 'a dispatcher received nothing');
  assert.deepEqual([result.calls, seenIds.size, result.stuck, result.lost], [wanted, wanted, 0, 0], 'a call was lost or doubled, or a phone was lost');
}

await (process.env.LOAD_TEST_SERVER ? serve() : play());
