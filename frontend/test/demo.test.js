import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BEAT_KEYS, REPLAY_KEYS } from '../src/demo/beats.js';
import { createLocalSim } from '../src/demo/localSim.js';

const read = (path) => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'));
const data = {
  graphData: read('backend/data/graph.json'),
  predictions: read('ml/output/predictions.json'),
  hospitals: read('backend/data/hospitals.json').hospitals,
  demand: read('backend/data/demand.json'),
  waitingSpots: read('backend/data/waitingSpots.json'),
  story: read('backend/data/story.json'),
};

function openSim() {
  const messages = [];
  const sim = createLocalSim({ ...data, send: (message) => messages.push(message) });
  sim.start();
  const run = (seconds) => { for (let i = 0; i < seconds * 20; i++) sim.step(50); };
  const last = (type) => messages.findLast((message) => message.type === type)?.payload;
  return { sim, messages, run, last };
}

test('the demo starts with the city and answers the visitor\'s commands', () => {
  const { sim, messages, run, last } = openSim();
  assert.deepEqual(messages.map(({ type }) => type), ['city', 'snapshot']);
  const { position } = last('city').network.junctions[0];

  sim.run('createEmergency', { type: 'stroke', severity: 1, position });
  run(1);
  assert.equal(last('emergency.updated').status, 'TO_PATIENT');

  sim.run('updateSimulation', { corridorEnabled: false, speed: 10 });
  run(1);
  assert.equal(last('state').corridorEnabled, false);
  assert.equal(last('state').speed, 10);

  const quiet = sim.run('trafficLevels');
  sim.run('addCongestion', { position, radiusMeters: 150, multiplier: 6, durationMinutes: 5 });
  assert.equal(last('traffic.updated').congestion.length, 1);
  const jammed = sim.run('trafficLevels');
  assert.ok(jammed.some((level, i) => level > quiet[i] * 5));

  sim.run('reset');
  assert.deepEqual([last('snapshot').emergencies, last('snapshot').congestion, last('snapshot').simTime], [[], [], 0]);
  assert.equal(last('snapshot').corridorEnabled, true);
});

test('when ambulances are busy, the visitor can move a free one to close the gap', () => {
  const { sim, run, last } = openSim();
  const quiet = sim.run('coverage');
  assert.equal(quiet.free, 6);
  assert.equal(quiet.suggestion, null);

  // Calls from all over the map, until the free ambulances leave a gap.
  const { junctions } = last('city').network;
  let suggestion = null;
  for (let i = 0; i < 5 && !suggestion; i++) {
    const { position } = junctions[Math.floor((i * junctions.length) / 5)];
    sim.run('createEmergency', { type: 'other', severity: 2, position });
    run(0.1);
    ({ suggestion } = sim.run('coverage'));
  }
  assert.ok(suggestion, 'a move was suggested');
  assert.ok(suggestion.afterSeconds < suggestion.beforeSeconds);

  const find = () => last('state').ambulances.find(({ id }) => id === suggestion.ambulanceId);
  sim.run('repositionAmbulance', { id: suggestion.ambulanceId, nodeId: suggestion.nodeId });
  run(0.1);
  assert.equal(find().status, 'AVAILABLE');
  assert.ok(find().etaSeconds > 0, 'it is driving');
  // The map already counts the place it is driving to.
  assert.equal(sim.run('coverage').now.averageSeconds, Math.round(suggestion.afterSeconds));
});

test('bad commands are refused with a clear message', () => {
  const { sim } = openSim();
  assert.throws(() => sim.run('createEmergency', { type: 'stroke', severity: 1, position: [0, 0] }), /too far/);
  assert.throws(() => sim.run('checkPlace', { position: [0, 0] }), /too far/);
  assert.throws(() => sim.run('constructor'), /Unknown command/);
});

test('the story explains every moment in order, in about a minute', () => {
  const { sim, messages, last } = openSim();
  sim.run('story.start');
  let seconds = 0;
  while (!last('story.finished') && seconds < 120) {
    sim.step(50);
    seconds += 0.05;
  }
  const beats = messages.filter(({ type }) => type === 'story.beat').map(({ payload }) => payload);
  assert.deepEqual(beats.map(({ key }) => key), BEAT_KEYS);
  assert.ok(beats.every(({ title, why, points }) => title && why && points.flat().every(Number.isFinite)));
  assert.ok(seconds > 50 && seconds < 70, `took ${seconds} s`);

  // The map must not show the new route while the jam is still being explained.
  const firstReroute = messages.findIndex(({ type, payload }) => type === 'emergency.updated' && payload.reroutes.length > 0);
  assert.ok(firstReroute > messages.findIndex(({ type, payload }) => type === 'story.beat' && payload.key === 'reroute'));

  // The card's numbers are the trip that was just shown.
  const { corridor } = last('story.finished');
  const shown = messages.findLast(({ type, payload }) => type === 'emergency.updated' && payload.status === 'COMPLETED').payload;
  assert.equal(shown.times.atHospital - shown.times.created, corridor['story-1'].totalSeconds);
});

test('the pace does not change what happens', () => {
  const play = (stepMs) => {
    const { sim, messages, last } = openSim();
    sim.run('story.start');
    for (let i = 0; i < 200_000 / stepMs && !last('story.finished'); i++) sim.step(stepMs);
    return messages.filter(({ type }) => type === 'emergency.updated' || type === 'signal.decision');
  };
  assert.deepEqual(play(50), play(170));
});

test('after the story, the same call is replayed with the planned waiting spots', () => {
  const { sim, messages, last } = openSim();
  assert.throws(() => sim.run('story.replay'), /story first/);
  const playUntil = (type, limit) => {
    let seconds = 0;
    for (; !last(type) && seconds < limit; seconds += 0.05) sim.step(50);
    return seconds;
  };
  sim.run('story.start');
  playUntil('story.finished', 120);
  const start = messages.length;
  sim.run('story.replay');
  const seconds = playUntil('replay.finished', 60);
  assert.ok(seconds < 35, `took ${seconds} s`);
  const replay = messages.slice(start);

  const snapshot = replay.findLast(({ type }) => type === 'snapshot').payload;
  const spots = data.story.plannedSpots.map((id) => data.graphData.nodes.find((node) => node.id === id));
  snapshot.ambulances.forEach((ambulance, i) => {
    assert.ok(Math.abs(ambulance.position[0] - spots[i].lat) < 1e-5 && Math.abs(ambulance.position[1] - spots[i].lon) < 1e-5);
  });
  const beats = replay.filter(({ type }) => type === 'story.beat').map(({ payload }) => payload);
  assert.deepEqual(beats.map(({ key }) => key), REPLAY_KEYS);
  assert.ok(beats.every(({ points }) => points.flat().every(Number.isFinite)));

  // The card's three times are measured, and the third is the trip just shown.
  const { normal, corridor, planned } = last('replay.finished');
  const shown = replay.findLast(({ type, payload }) => type === 'emergency.updated' && payload.id === 'story-1').payload;
  assert.equal(shown.times.atHospital - shown.times.created, planned['story-1'].totalSeconds);
  assert.ok(planned['story-1'].totalSeconds < corridor['story-1'].totalSeconds && corridor['story-1'].totalSeconds < normal['story-1'].totalSeconds);
});

test('the visitor can send another ambulance, and cancel a call', () => {
  const { sim, run, last } = openSim();
  const { position } = last('city').network.junctions[0];
  sim.run('createEmergency', { type: 'other', severity: 2, position });
  run(1);
  const { id, ambulanceId: from } = last('emergency.updated');
  const options = sim.run('assignmentOptions', { id });
  assert.equal(options.length, 6);
  assert.deepEqual([options[0].ambulanceId, options[0].current, options[0].recommended], [from, true, true]);
  const to = options[1].ambulanceId;
  sim.run('assignAmbulance', { id, from, to });
  assert.equal(last('emergency.updated').ambulanceId, to);
  assert.throws(() => sim.run('assignAmbulance', { id, from, to }), /just changed/);
  sim.run('cancelEmergency', { id, reason: 'false_alarm' });
  run(1);
  assert.equal(last('emergency.updated').status, 'CANCELLED');
  assert.ok(last('state').ambulances.every(({ emergencyId }) => emergencyId === null));
});

test('the visitor can compare routes and choose one', () => {
  const { sim, run, last } = openSim();
  const { junctions } = last('city').network;
  for (const { position } of junctions) {
    sim.run('reset');
    sim.run('createEmergency', { type: 'other', severity: 3, position });
    run(0.2);
    const { id, ambulanceId, status } = last('emergency.updated');
    if (status !== 'TO_PATIENT') continue;
    const [now, other] = sim.run('routeOptions', { id });
    assert.ok(now.current && now.path.length > 1 && now.signalSeconds >= 0);
    if (!other) continue;
    sim.run('chooseRoute', { id, via: other.via });
    const { ambulanceId: changed, route } = last('route.updated');
    assert.equal(changed, ambulanceId);
    assert.deepEqual(route.at(-1), now.path.at(-1), 'it still ends at the patient');
    assert.notDeepEqual(route, now.path);
    return;
  }
  assert.fail('no junction had two routes');
});

test('the map gets the areas with the most expected calls first', () => {
  const { sim } = openSim();
  const night = (sim.run('updateSimulation', { hour: 3 }), sim.run('expectedCalls'));
  const evening = (sim.run('updateSimulation', { hour: 18 }), sim.run('expectedCalls'));
  assert.deepEqual([night.from, night.to, evening.from, evening.to], [0, 4, 16, 20]);
  assert.ok(evening.callsPerHour > night.callsPerHour);
  const calls = evening.areas.map(({ callsPerHour }) => callsPerHour);
  assert.deepEqual(calls, calls.toSorted((a, b) => b - a));
  assert.ok(Math.abs(calls.reduce((sum, value) => sum + value, 0) - evening.callsPerHour) < 1e-9);
});
