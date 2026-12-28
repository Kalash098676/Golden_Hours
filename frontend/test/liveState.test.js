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

test('bed updates keep the hospital name', () => {
  const next = liveReducer(start, { type: 'hospital.updated', payload: { id: 'h', freeBeds: 2 } });
  assert.deepEqual(next.hospitals.h, { id: 'h', name: 'City', freeBeds: 2 });
});
