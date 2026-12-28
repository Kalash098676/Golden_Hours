import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createEmergency, createWorld, tick, updateCorridor } from '../src/core/engine.js';
import { createRng } from '../src/core/rng.js';
import { createGraph } from '../src/core/routing/graph.js';
import { buildSeedData } from '../src/core/seedData.js';
import { createSignal, stepSignal } from '../src/core/signals/controller.js';
import { junctionOccupiedBy, junctionsAhead, resolveRequests } from '../src/core/signals/corridor.js';
import { parseTimings } from '../src/http/routes/signals.js';
import { loadGraph, readDataFile } from '../src/loadGraph.js';

// ---------- One signal on its own ----------

const steps = (signal, seconds, input) => {
  const seen = [];
  for (let i = 0; i < seconds * 10; i++) {
    signal = stepSignal(signal, input);
    const label = `${signal.state}${signal.phase}`;
    if (seen.at(-1)?.label !== label) seen.push({ label, ticks: 0 });
    seen.at(-1).ticks += 1;
  }
  return { signal, seen };
};

test('the normal cycle has the right order and length', () => {
  const { seen } = steps(createSignal('J'), 120);
  assert.deepEqual(seen.slice(0, 7).map((s) => s.label),
    ['GREEN0', 'YELLOW0', 'ALL_RED0', 'GREEN1', 'YELLOW1', 'ALL_RED1', 'GREEN0']);
  assert.deepEqual(seen.slice(1, 6).map((s) => s.ticks), [30, 20, 200, 30, 20]);
});

test('a request switches early, but only through yellow and all-red', () => {
  const { seen } = steps(createSignal('J', { offset: 10 }), 40, { wantedPhase: 1 });
  assert.deepEqual(seen.map((s) => s.label), ['YELLOW0', 'ALL_RED0', 'GREEN1']);
  assert.ok(seen[2].ticks > 200); // held for longer than its normal 20 s
});

test('a new green gets its minimum time before a request can end it', () => {
  const { seen } = steps(createSignal('J'), 7, { wantedPhase: 1 });
  assert.equal(seen[0].label, 'GREEN0');
  assert.equal(seen[0].ticks, 49); // the 50th tick turns it yellow
});

test('after the request ends, the cycle continues with the other road', () => {
  const held = steps(createSignal('J', { offset: 10 }), 60, { wantedPhase: 1 }).signal;
  const { seen } = steps(held, 6);
  assert.deepEqual(seen.map((s) => s.label), ['YELLOW1', 'ALL_RED1', 'GREEN0']);
});

test('a signal never changes direction while the junction is occupied', () => {
  const { signal } = steps(createSignal('J'), 300, { wantedPhase: 1, occupied: true });
  assert.equal(signal.state, 'GREEN');
  assert.equal(signal.phase, 0);
});

// ---------- Who wins ----------

const request = (ambulanceId, changes) =>
  ({ ambulanceId, phase: 0, severity: 2, patientOnBoard: false, etaSeconds: 10, ...changes });

test('conflict rules apply in order: severity, patient, arrival, id', () => {
  const cases = [
    [request('b', { severity: 1, etaSeconds: 25 }), request('a', { patientOnBoard: true, phase: 1 }), 'higher severity'],
    [request('b', { patientOnBoard: true, etaSeconds: 25 }), request('a', { phase: 1 }), 'patient on board'],
    [request('b', { etaSeconds: 5 }), request('a', { phase: 1 }), 'earlier arrival'],
    [request('a'), request('b', { phase: 1 }), 'lower ID'],
  ];
  for (const [winner, loser, reason] of cases) {
    for (const order of [[winner, loser], [loser, winner]]) {
      assert.deepEqual(resolveRequests(order), { winner, loser, reason });
    }
  }
});

test('ambulances that need the same phase are not in conflict', () => {
  assert.equal(resolveRequests([request('a'), request('b')]).loser, null);
});

// ---------- A crossing: x is the signal, with 333 m of road on each side ----------

const at = { n: [0.003, 0], s: [-0.003, 0], e: [0, 0.003], w: [0, -0.003], x: [0, 0] };
const road = (from, to, roadType) => ({
  id: `${from}${to}`, from, to, length: 333, speedKmh: 36, roadType, name: roadType, geometry: [at[from], at[to]],
});
const crossing = createGraph({
  nodes: Object.entries(at).map(([id, [lat, lon]]) => ({ id, lat, lon, signal: id === 'x' })),
  edges: ['n', 's'].flatMap((p) => [road(p, 'x', 'primary'), road('x', p, 'primary')])
    .concat(['e', 'w'].flatMap((p) => [road(p, 'x', 'tertiary'), road('x', p, 'tertiary')])),
});
const crossingWorld = (starts, corridor) => createWorld(crossing, {
  ambulances: starts.map((nodeId, i) => ({ id: `a${i}`, code: `A${i}`, nodeId })),
  hospitals: [{ id: 'h', name: 'H', nodeId: 'n', specialties: ['general'], totalBeds: 9, freeBeds: 9 }],
  corridor: { enabled: true, thresholdSeconds: 30, ...corridor },
});
const call = (graph, world, id, nodeId, severity = 1, type = 'other') =>
  createEmergency(graph, world, { id, type, severity, nodeId }).world;
const timeToPatient = (world) => {
  for (let i = 0; i < 3000; i++) {
    const result = tick(crossing, world);
    world = result.world;
    const reached = result.events.find((e) => e.emergency?.status === 'ON_SCENE');
    if (reached) return reached.emergency;
  }
  return assert.fail('never arrived');
};

test('opposite roads share a phase and crossing roads do not', () => {
  const [junction] = crossing.junctions.list;
  const phase = Object.fromEntries(junction.approaches.map((a) => [a.edgeId, a.phase]));
  assert.deepEqual(phase, { nx: 0, sx: 0, ex: 1, wx: 1 });
});

test('looking ahead: found within the threshold, ignored beyond it or at the last stop', () => {
  const route = { edgeIds: ['wx', 'xe'], edgeIndex: 0, offset: 0 };
  assert.equal(junctionsAhead(crossing, route, 30).length, 0); // 33 s away
  assert.equal(junctionsAhead(crossing, { ...route, offset: 100 }, 30)[0].phase, 1);
  assert.equal(junctionsAhead(crossing, { ...route, edgeIds: ['wx'], offset: 300 }, 30).length, 0);
});

test('inside the junction only until 15 m past it', () => {
  const route = (edgeIndex, offset) => ({ edgeIds: ['wx', 'xe'], edgeIndex, offset });
  assert.equal(junctionOccupiedBy(crossing, route(0, 330)), null);
  assert.ok(junctionOccupiedBy(crossing, route(1, 5)));
  assert.equal(junctionOccupiedBy(crossing, route(1, 20)), null);
});

test('without the corridor the ambulance waits at red; with it, it does not', () => {
  // West to east needs phase 1. It arrives at 33 s; normally that is yellow or red until 35 s.
  const normal = timeToPatient(call(crossing, crossingWorld(['w'], { enabled: false }), 'e1', 'e'));
  const helped = timeToPatient(call(crossing, crossingWorld(['w']), 'e1', 'e'));
  assert.ok(normal.secondsAtRed > 1, `waited ${normal.secondsAtRed}`);
  assert.equal(helped.secondsAtRed, 0);
  assert.ok(Math.abs(normal.times.atPatient - helped.times.atPatient - normal.secondsAtRed) < 0.3);
});

test('a conflict is logged once with its reason, and the critical patient goes first', () => {
  let world = crossingWorld(['w', 's']);
  world = call(crossing, world, 'minor', 'e', 3);
  world = call(crossing, world, 'critical', 'n', 1);
  const decisions = [];
  const arrivals = [];
  for (let i = 0; i < 1200; i++) {
    const result = tick(crossing, world);
    world = result.world;
    for (const event of result.events) {
      if (event.type === 'SIGNAL_DECISION') decisions.push(event.decision);
      if (event.emergency?.status === 'ON_SCENE') arrivals.push(event.emergency.id);
    }
  }
  assert.deepEqual(arrivals, ['critical', 'minor']);
  assert.equal(decisions.length, 1);
  assert.equal(decisions[0].reason, 'higher severity');
  assert.equal(decisions[0].winner.severity, 1);
});

test('timings are validated', () => {
  assert.deepEqual(parseTimings({ green: [30, 20], yellow: 3, allRed: 2 }), { green: [30, 20], yellow: 3, allRed: 2 });
  for (const bad of [{}, { green: [30], yellow: 3, allRed: 2 }, { green: [30, 5], yellow: 3, allRed: 2 },
    { green: [30, 20], yellow: 0, allRed: 2 }, { green: [30, 20], yellow: 3, allRed: 0 }]) {
    assert.throws(() => parseTimings(bad), { status: 400 });
  }
});

// ---------- Safety on the real map, with many random emergencies ----------

const city = await loadGraph();
const seed = buildSeedData(city, (await readDataFile('hospitals.json')).hospitals, 42);

function stressTest({ randomSeed, corridorEnabled }) {
  const rng = createRng(randomSeed);
  const places = [...city.nodes.keys()];
  let world = createWorld(city, {
    ambulances: seed.ambulances.map(({ code, homeNodeId }) => ({ id: code, code, nodeId: homeNodeId })),
    hospitals: seed.hospitals.map((h) => ({ ...h, id: h.name, totalBeds: 50, freeBeds: 50 })),
    signals: seed.signals,
  });
  world = updateCorridor(world, { enabled: corridorEnabled });
  const enteredOn = new Map(); // ambulance id -> { junctionId, phase }
  let decisions = 0;
  let created = 0;

  for (let i = 0; i < 40_000 && (created < 25 || world.emergencies.length > 0); i++) {
    if (created < 25 && i % 300 === 0) {
      world = call(city, world, `e${created++}`, rng.pick(places), rng.int(1, 3), rng.pick(['cardiac', 'accident', 'other']));
    }
    const before = world;
    const result = tick(city, world);
    world = result.world;
    decisions += result.events.filter((e) => e.type === 'SIGNAL_DECISION').length;

    world.signals.forEach((signal, k) => {
      const old = before.signals[k];
      const allowed = { GREEN: ['GREEN', 'YELLOW'], YELLOW: ['YELLOW', 'ALL_RED'], ALL_RED: ['ALL_RED', 'GREEN'] };
      assert.ok(allowed[old.state].includes(signal.state), `${old.state} -> ${signal.state}`);
      if (signal.phase !== old.phase) assert.equal(old.state, 'ALL_RED');
    });

    const signalOf = new Map(world.signals.map((s) => [s.junctionId, s]));
    world.ambulances.forEach((ambulance, k) => {
      const old = before.ambulances[k];
      if (!ambulance.route || !junctionOccupiedBy(city, ambulance.route)) enteredOn.delete(ambulance.id);
      if (!ambulance.route || old.route?.edgeIds !== ambulance.route.edgeIds) return;
      for (let e = old.route.edgeIndex; e < ambulance.route.edgeIndex; e++) {
        const entry = city.junctions.entries.get(ambulance.route.edgeIds[e]);
        if (!entry) continue;
        const signal = signalOf.get(entry.junctionId);
        assert.ok(signal.state === 'GREEN' && signal.phase === entry.phase, 'entered without green');
        enteredOn.set(ambulance.id, entry);
      }
    });
    for (const { junctionId, phase } of enteredOn.values()) {
      const signal = signalOf.get(junctionId);
      assert.ok(signal.state === 'GREEN' && signal.phase === phase, 'signal changed with an ambulance inside');
    }
  }
  assert.equal(created, 25);
  assert.equal(world.emergencies.length, 0, 'every trip finishes, so nothing is stuck');
  return decisions;
}

for (const corridorEnabled of [true, false]) {
  test(`city safety rules hold with the corridor ${corridorEnabled ? 'on' : 'off'}`, () => {
    let decisions = 0;
    for (const randomSeed of [1, 2, 3]) decisions += stressTest({ randomSeed, corridorEnabled });
    if (corridorEnabled) assert.ok(decisions > 0, 'the test should include real conflicts');
    else assert.equal(decisions, 0);
  });
}
