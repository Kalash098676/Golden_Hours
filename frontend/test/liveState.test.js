import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initialState, liveReducer } from '../src/state/liveState.js';

const emergency = (id, severity, status = 'WAITING', created = 0) => ({ id, severity, status, times: { created } });
const start = liveReducer(initialState, {
  type: 'snapshot',
  payload: {
    tick: 1, speed: 1,
    ambulances: [{ id: 'a', code: 'AMB-1', status: 'AVAILABLE' }],
    hospitals: [{ id: 'h', name: 'City', freeBeds: 3 }],
    emergencies: [emergency('e1', 3)],
    congestion: [],
  },
});
const update = (state, payload) => liveReducer(state, { type: 'emergency.updated', payload });

test('position updates keep the ambulance code', () => {
  const next = liveReducer(start, { type: 'state', payload: { tick: 2, ambulances: [{ id: 'a', status: 'ON_SCENE' }] } });
  assert.deepEqual(next.ambulances, [{ id: 'a', code: 'AMB-1', status: 'ON_SCENE' }]);
  assert.equal(next.sim.tick, 2);
});

test('emergencies are sorted by severity and move to finished when completed', () => {
  let state = update(start, emergency('e2', 1));
  assert.deepEqual(state.emergencies.map((e) => e.id), ['e2', 'e1']);
  state = update(state, emergency('e2', 1, 'COMPLETED'));
  assert.deepEqual(state.emergencies.map((e) => e.id), ['e1']);
  assert.deepEqual(state.finished.map((e) => e.id), ['e2']);
});

test('history has no duplicates and is limited', () => {
  let state = update(start, emergency('x1', 1, 'COMPLETED'));
  const payload = ['x1', 'x2', 'x3', 'x4', 'x5', 'x6'].map((id) => emergency(id, 1, 'COMPLETED'));
  state = liveReducer(state, { type: 'history.loaded', payload: { finished: payload, decisions: [] } });
  assert.deepEqual(state.finished.map((e) => e.id), ['x1', 'x2', 'x3', 'x4', 'x5']);
});

test('signal decisions are listed newest first', () => {
  let state = start;
  for (const id of ['1', '2', '2']) state = liveReducer(state, { type: 'signal.decision', payload: { id } });
  assert.deepEqual(state.decisions.map((d) => d.id), ['2', '1']);
});

test('congestion is replaced as a whole', () => {
  const next = liveReducer(start, { type: 'traffic.updated', payload: { congestion: [{ id: 'c' }] } });
  assert.deepEqual(next.congestion, [{ id: 'c' }]);
});

test('each new step gives one notice, and notices can expire', () => {
  const call = { ...emergency('n1', 1, 'TO_PATIENT'), type: 'cardiac', ambulanceId: 'a' };
  let state = update(start, call);
  assert.deepEqual(state.notices, [{ id: 'n1-TO_PATIENT-a', text: 'AMB-1 is on the way to a critical cardiac patient' }]);
  state = update(state, call); // the same status again
  assert.equal(state.notices.length, 1);
  state = liveReducer(state, { type: 'notice.expired', payload: 'n1-TO_PATIENT-a' });
  assert.deepEqual(state.notices, []);
});

test('a call that goes to another ambulance gives a notice, and a cancelled one leaves the lists', () => {
  const call = { ...emergency('n1', 1, 'TO_PATIENT'), type: 'cardiac', ambulanceId: 'a' };
  let state = update(update(start, call), { ...call, ambulanceId: 'b' });
  assert.equal(state.notices.length, 2);
  state = update(state, { ...call, status: 'CANCELLED' });
  assert.equal(state.notices.at(-1).text, 'Cancelled: critical cardiac patient');
  assert.ok(!state.emergencies.some(({ id }) => id === 'n1') && !state.finished.some(({ id }) => id === 'n1'));
});

test('a call that was closed by hand is listed on its own, and never as finished', () => {
  const state = update(start, { ...emergency('e1', 3, 'INTERRUPTED'), type: 'other', closed: { outcome: 'arrived', by: 'x' } });
  assert.deepEqual([state.emergencies.length, state.finished.length, state.interrupted.map(({ id }) => id)], [0, 0, ['e1']]);
  const loaded = liveReducer(state, { type: 'history.loaded', payload: { finished: [], decisions: [], interrupted: [emergency('e0', 1, 'INTERRUPTED')] } });
  assert.deepEqual(loaded.interrupted.map(({ id }) => id).toSorted(), ['e0', 'e1']);
});

test('the whole way of an ambulance comes with the snapshot, changes, and leaves with the call', () => {
  const trip = { ambulanceId: 'a', emergencyId: 'c', signals: [], laterSignals: [], toHospital: null };
  let state = liveReducer(initialState, { type: 'snapshot', payload: { ambulances: [], hospitals: [], emergencies: [], signals: [], congestion: [], trips: [trip] } });
  state = liveReducer(state, { type: 'trip.updated', payload: { ...trip, emergencyId: 'd' } });
  assert.deepEqual(state.trips.map(({ emergencyId }) => emergencyId), ['d']);
  assert.deepEqual(liveReducer(state, { type: 'trip.updated', payload: { ambulanceId: 'a', emergencyId: null } }).trips, []);
});
