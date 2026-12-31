import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServers } from '../src/api/server.js';
import { navigationLink } from '../src/navigation.js';
import { createSiren } from '../src/siren.js';
import { createStepQueue, stepOf } from '../src/stepQueue.js';

const JOB = 'job';
const step = (name, emergencyId = JOB) => ({ emergencyId, step: name });
const refusal = (code, status = 409) => Object.assign(new Error(code), { code, status });
const memory = (data = {}) => ({ data, getItem: (key) => data[key] ?? null, setItem: (key, value) => { data[key] = value; }, removeItem: (key) => { delete data[key]; } });

/** answer(item): what the server does with it. */
function setUp(t, { storage = memory(), owner = 'crew', answer = () => {} } = {}) {
  const [sent, clock, state] = [[], { now: 1_000_000 }, { answer, last: null }];
  const queue = createStepQueue({ owner, storage, now: () => clock.now, onChange: (change) => { state.last = change; }, send: async (item, ago) => { await state.answer(item); sent.push([item.step ?? item.severity, ago]); } });
  t.after(() => queue.stop());
  return { queue, sent, clock, state, storage };
}
const offline = () => { throw new Error('no network'); };

test('steps pressed without network arrive once, in order, and with their age', async (t) => {
  const { queue, sent, clock, state } = setUp(t, { answer: offline });
  await queue.add(step('TO_PATIENT'));
  clock.now += 60_000;
  await queue.add({ emergencyId: JOB, severity: 1, reason: 'bleeding' });
  await queue.add(step('ON_SCENE'));
  await queue.add(step('ON_SCENE')); // a second tap
  assert.equal(state.last.waiting.length, 3);
  assert.equal(stepOf({ id: JOB, status: 'TO_PATIENT' }, queue.getWaiting()), 'TO_HOSPITAL');
  clock.now += 60_000;
  state.answer = () => {};
  await Promise.all([queue.flush(), queue.flush()]);
  assert.deepEqual(sent, [['TO_PATIENT', 120], [1, 60], ['ON_SCENE', 60]]);
  assert.deepEqual(state.last, { waiting: [], refused: null });
});

test('they survive a reload, but another driver never sends them', async (t) => {
  const first = setUp(t, { answer: offline });
  await first.queue.add(step('TO_PATIENT'));
  assert.doesNotMatch(first.storage.data['goldenhour.steps'], /address|position/);
  assert.equal(setUp(t, { storage: first.storage, owner: 'other' }).queue.getWaiting().length, 0);
  assert.equal(setUp(t, { storage: first.storage }).queue.getWaiting().length, 1);
});

test('the server decides what happens to a step that does not fit', async (t) => {
  const { queue, sent, state } = setUp(t, { answer: () => { throw refusal('TOO_EARLY'); } });
  await queue.add(step('ON_SCENE'));
  assert.equal(queue.getWaiting().length, 1, 'too early: again later');
  state.answer = () => { throw refusal('STEP_DONE'); };
  await queue.flush();
  assert.deepEqual([queue.getWaiting().length, state.last.refused], [0, null], 'it had arrived, only the answer was lost');
  state.answer = offline;
  await queue.add(step('TO_HOSPITAL', 'old'));
  await queue.add({ emergencyId: 'old', severity: 2, reason: null });
  await queue.add(step('TO_PATIENT', 'new'));
  state.answer = ({ emergencyId }) => { if (emergencyId === 'old') throw refusal('CALL_OVER'); };
  await queue.flush();
  assert.deepEqual([sent.length, state.last.refused], [1, 'CALL_OVER'], 'the driver hears of it, and the next call goes on');
});

test('what follows a refused step goes with it, so nothing blocks the rest of the trip', async (t) => {
  const { queue, sent, state } = setUp(t, { answer: offline });
  await queue.add(step('TO_PATIENT'));
  await queue.add({ emergencyId: JOB, severity: 1, reason: null }); // only possible after that step
  state.answer = ({ step: name }) => { throw refusal(name ? 'NOT_POSSIBLE_NOW' : 'TOO_EARLY'); };
  await queue.flush();
  assert.deepEqual(state.last, { waiting: [], refused: 'NOT_POSSIBLE_NOW' });
  state.answer = () => {};
  await queue.add(step('TO_PATIENT'));
  assert.equal(sent.length, 1);
});

test('blocked storage does not stop a driver', async (t) => {
  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
  const { queue, sent } = setUp(t, { storage: blocked });
  await queue.add(step('TO_PATIENT'));
  assert.equal(sent.length, 1);
});

test('the page changes to the other server, and two failures at once do not change back', () => {
  const two = createServers(['https://a.test', 'https://b.test']);
  assert.equal(two.switchFrom('https://a.test'), true);
  assert.equal(two.switchFrom('https://a.test'), false);
  assert.equal(two.get(), 'https://b.test');
  assert.equal(two.switchFrom('https://b.test'), true);
  assert.equal(createServers(['']).switchFrom(''), false);
});

test('the siren goes on until somebody stops it, and vibrates without sound', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const log = [];
  const siren = createSiren({ Audio: undefined, vibrate: (pattern) => log.push(pattern) });
  siren.start();
  siren.start();
  t.mock.timers.tick(3000);
  assert.equal(log.length, 3);
  siren.stop();
  t.mock.timers.tick(9000);
  assert.deepEqual([log.length, log.at(-1)], [4, 0]);
});

test('each kind of phone gets a link that opens its navigation', () => {
  const place = [12.97, 77.64];
  assert.equal(navigationLink(place, 'Linux; Android 15'), 'geo:12.970000,77.640000?q=12.970000,77.640000');
  assert.match(navigationLink(place, 'iPhone'), /^https:\/\/maps\.apple\.com/);
  assert.match(navigationLink(place, 'Windows'), /destination=12\.970000,77\.640000$/);
});
