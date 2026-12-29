import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { assessPatient } from '../src/core/condition.js';
import { runRules } from '../src/core/costStudy.js';
import { createEmergency, createWorld, tick, updateCorridor } from '../src/core/engine.js';
import { createGraph } from '../src/core/routing/graph.js';
import { createSignal, stepSignal } from '../src/core/signals/controller.js';
import { priorityFor } from '../src/core/signals/policy.js';
import { stateMessage } from '../src/ws/messages.js';

const labelsOf = (signal, seconds, input) => {
  const seen = [];
  for (let i = 0; i < seconds * 10; i++) {
    signal = stepSignal(signal, input);
    const label = `${signal.state}${signal.phase}`;
    if (seen.at(-1)?.label !== label) seen.push({ label, ticks: 0 });
    seen.at(-1).ticks += 1;
  }
  return seen;
};
const LIMITED = { mayCutShort: false };

test('the policy: critical full, serious limited, normal none', () => {
  const on = { enabled: true };
  assert.deepEqual([1, 2, 3].map((severity) => priorityFor(severity, on)), ['FULL', 'LIMITED', 'NONE']);
  assert.deepEqual([1, 2, 3].map((severity) => priorityFor(severity, { enabled: false })), [null, null, null]);
  assert.deepEqual([1, 2, 3].map((severity) => priorityFor(severity, { ...on, sameForAll: true })), ['FULL', 'FULL', 'FULL']);
});

test('limited priority keeps a green on for longer than normal', () => {
  const seen = labelsOf(createSignal('J'), 60, { ...LIMITED, wantedPhase: 0 });
  assert.deepEqual(seen.map(({ label }) => label), ['GREEN0']);
});

test('limited priority never shortens the green, yellow or all-red of the other road', () => {
  const seen = labelsOf(createSignal('J'), 60, { ...LIMITED, wantedPhase: 1 });
  assert.deepEqual(seen.map(({ label, ticks }) => [label, ticks]).slice(0, 3), [['GREEN0', 299], ['YELLOW0', 30], ['ALL_RED0', 20]]);
  assert.equal(seen[3].label, 'GREEN1');
  assert.ok(seen[3].ticks > 200, 'and then its own green stays on');
});

test('limited priority cannot take back a green that has just ended', () => {
  const inYellow = createSignal('J', { offset: 31 }); // phase 0 has ended, and the other road is next
  assert.equal(inYellow.state, 'YELLOW');
  const next = (input) => labelsOf(inYellow, 10, { wantedPhase: 0, ...input }).at(-1).label;
  assert.equal(next(LIMITED), 'GREEN1');
  assert.equal(next({}), 'GREEN0'); // a critical patient can
});

// A crossing with 333 m (33 s) of road on each side. North to south is phase 0.
const at = { n: [0.003, 0], s: [-0.003, 0], e: [0, 0.003], w: [0, -0.003], x: [0, 0] };
const road = (from, to, roadType) => ({
  id: `${from}${to}`, from, to, length: 333, speedKmh: 36, roadType, name: roadType, geometry: [at[from], at[to]],
});
const crossing = createGraph({
  nodes: Object.entries(at).map(([id, [lat, lon]]) => ({ id, lat, lon, signal: id === 'x' })),
  edges: ['n', 's'].flatMap((p) => [road(p, 'x', 'primary'), road('x', p, 'primary')])
    .concat(['e', 'w'].flatMap((p) => [road(p, 'x', 'tertiary'), road('x', p, 'tertiary')])),
});
const [{ id: junctionId }] = crossing.junctions.list;
const hospitals = [{ id: 'h', name: 'H', nodeId: 'n', specialties: ['general'], totalBeds: 9, freeBeds: 9 }];
/** One ambulance per start, each with its own patient. */
const cityWith = (trips, { offset = 0 } = {}) => trips.reduce(
  (world, { to, severity }, i) => createEmergency(crossing, world, { id: `e${i}`, type: 'other', severity, nodeId: to }).world,
  createWorld(crossing, {
    ambulances: trips.map(({ from }, i) => ({ id: `a${i}`, code: `A${i}`, nodeId: from })),
    hospitals, signals: [{ junctionId, offset }], corridor: { enabled: true, thresholdSeconds: 10 },
  }),
);
const run = (world, seconds, onTick = () => {}) => {
  for (let i = 0; i < seconds * 10; i++) {
    const result = tick(crossing, world);
    ({ world } = result);
    onTick(world, result.events);
  }
  return world;
};
const redSeconds = (severity, offset) => run(cityWith([{ from: 'w', to: 'e', severity }], { offset }), 130).emergencies[0].secondsAtRed;

test('at red, only the critical patient gets an early green', () => {
  // The other road's green has just begun when the ambulance comes close.
  const [critical, serious, normal] = [1, 2, 3].map((severity) => redSeconds(severity, 40));
  assert.ok(critical < 5, `critical ${critical}`);
  assert.ok(serious > 20, `serious ${serious}`);
  assert.equal(serious, normal);
});

test('a green that would end is kept on for a serious patient, but not for a normal one', () => {
  const offset = 24; // the side road's green normally ends 31 s after the start, 2 s before the ambulance comes
  assert.equal(redSeconds(1, offset), 0);
  assert.equal(redSeconds(2, offset), 0);
  assert.ok(redSeconds(3, offset) > 20);
});

test('a normal patient changes nothing at the signals', () => {
  const lights = (severity) => {
    const seen = [];
    let world = cityWith([{ from: 'w', to: 'e', severity }], { offset: 40 });
    if (severity === 1) world = updateCorridor(world, { enabled: false });
    run(world, 120, ({ signals }) => seen.push(`${signals[0].state}${signals[0].phase}${signals[0].corridorFor}`));
    return seen;
  };
  assert.deepEqual(lights(3), lights(1)); // the same as with the corridor off
});

test('a new severity counts at the next junction at once', () => {
  let world = cityWith([{ from: 'n', to: 's', severity: 3 }, { from: 'w', to: 'e', severity: 3 }]);
  world = run(world, 30); // both ambulances are close to the signal
  assert.equal(world.signals[0].corridorFor, null);
  // As if the crew were already with the patient of the second ambulance.
  const emergencies = world.emergencies.map((item) => (item.id === 'e1' ? { ...item, status: 'TO_HOSPITAL' } : item));
  const raised = assessPatient({ ...world, emergencies }, {
    emergencyId: 'e1', ambulanceId: 'a1', severity: 1, reason: 'breathing', by: 'driver1', at: '',
  }).world;
  assert.equal(tick(crossing, raised).world.signals[0].corridorFor, 'a1');
});

test('conflicts: a critical patient beats a serious one, and a serious one never cuts a green', () => {
  const decisionsOf = (trips, options) => {
    const decisions = [];
    run(cityWith(trips, options), 60, (_, events) => decisions.push(...events.filter(({ type }) => type === 'SIGNAL_DECISION')));
    return decisions.map(({ decision: { winner, loser, action } }) => [winner.severity, loser.severity, action]);
  };
  const [side, main] = [{ from: 'w', to: 'e' }, { from: 'n', to: 's' }];
  assert.deepEqual(decisionsOf([{ ...side, severity: 1 }, { ...main, severity: 2 }], { offset: 40 }), [[1, 2, 'SWITCH']]);
  assert.deepEqual(decisionsOf([{ ...side, severity: 2 }, { ...main, severity: 3 }], { offset: 40 }), [[2, 3, 'WAIT_NORMAL_GREEN']]);
  assert.deepEqual(decisionsOf([{ ...side, severity: 3 }, { ...main, severity: 3 }], { offset: 40 }), []);
});

test('the driver is told which priority is active and what the light does now', () => {
  const help = (world, i = 0) => {
    const { priority, signalNow } = stateMessage(crossing, world, {}).payload.ambulances[i];
    return [priority, signalNow];
  };
  const start = (severity) => run(cityWith([{ from: 'w', to: 'e', severity }]), 1);
  assert.deepEqual([1, 2, 3].map((severity) => help(start(severity))), [['FULL', null], ['LIMITED', null], ['NONE', null]]);
  assert.deepEqual(help(updateCorridor(start(1), { enabled: false })), ['OFF', null]);
  const both = run(cityWith([{ from: 'w', to: 'e', severity: 1 }, { from: 'n', to: 's', severity: 2 }], { offset: 40 }), 26);
  assert.deepEqual([help(both, 0), help(both, 1)], [['FULL', 'HELPS'], ['LIMITED', 'OTHER_FIRST']]);
  const free = createWorld(crossing, { ambulances: [{ id: 'a', code: 'A', nodeId: 'n' }] });
  assert.deepEqual(help(free), [null, null]);
});

test('the experiment compares the same patient under both rules', () => {
  const input = {
    seed: 3, type: 'other', severity: 1, nodeId: 'e', clock: { dayType: 'weekday', startSeconds: 18 * 3600 },
    ambulances: [{ id: 'a', code: 'A', nodeId: 'w' }], hospitals,
  };
  const rule = { leadSeconds: 10, careful: false };
  const [off, old, ...rest] = runRules(crossing, input, [
    { ...rule, leadSeconds: null }, rule,
    ...[1, 2, 3].map((severity) => ({ ...rule, severity, sameForAll: true })),
    ...[1, 2, 3].map((severity) => ({ ...rule, severity })),
  ]);
  for (const same of [rest[0], rest[1], rest[2], rest[3]]) assert.deepEqual(same, old); // critical is unchanged
  assert.deepEqual(rest[5], off); // normal: exactly like normal signals
});

test('the saved experiment used the policy of the live map', async () => {
  const { bySeverity } = JSON.parse(await readFile(new URL('../../docs/cost.json', import.meta.url), 'utf8'));
  for (const rows of [bySeverity.waits, bySeverity.careful]) {
    assert.deepEqual(rows.map(({ severity, priority }) => priority === priorityFor(severity, { enabled: true })), [true, true, true]);
    const [critical, , normal] = rows;
    assert.deepEqual(critical.policy, critical.fullCorridor);
    assert.deepEqual([normal.policy.saved.mean, normal.policy.extraDelay.mean], [0, 0]);
    // Everyone's full corridor is the same, because the same trips are used.
    for (const { fullCorridor } of rows) assert.deepEqual(fullCorridor, critical.fullCorridor);
  }
});
