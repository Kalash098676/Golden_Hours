// Shadow mode on the pages: they record what people decided, and show the suggestion only afterwards.

import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { DISAGREE_REASONS as SERVER_REASONS, MISSED_REASONS as SERVER_MISSED } from '../../backend/src/core/shadow.js';
import { shadowReport } from '../../backend/src/core/shadowReport.js';
import { DISAGREE_REASONS, LEFT_OUT, MISSED_REASONS } from '../src/labels.js';

const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
after(() => vite.close());
const show = async (name, props, part = 'default') => renderToStaticMarkup(createElement((await vite.ssrLoadModule(`/src/components/${name}.jsx`))[part], props));
const ambulance = { id: 'a', code: 'AMB-1', status: 'AVAILABLE', emergencyId: null, location: 'GPS', duty: 'ON', free: true };
const call = { id: 'e', type: 'other', severity: 1, status: 'WAITING', ambulanceId: null, hospitalId: null, hospitalName: null, reroutes: [], severityLog: [], position: [0, 0], times: {} };
const list = (emergency) => show('EmergencyList', { calls: {}, emergencies: [emergency], finished: [], ambulances: [ambulance], onShow() {}, onAdd() {}, realOnly: true, shadow: true });

test('every reason of the server has words', () => {
  for (const [part, reasons] of Object.entries(SERVER_REASONS)) assert.deepEqual(Object.keys(DISAGREE_REASONS[part]), reasons);
  assert.deepEqual(Object.keys(MISSED_REASONS), SERVER_MISSED);
});

test('before the decision the page asks what happened, and offers nothing that sends an ambulance', async () => {
  const html = await list(call);
  assert.match(html, /Which ambulance did you send/);
  assert.doesNotMatch(html, /GoldenHour would|Send AMB|Choose ambulance|Compare routes|fastest/);
});

test('after it the page shows the suggestion and asks for a reason only if it was different', async () => {
  const decided = (same) => list({ ...call, status: 'TO_PATIENT', ambulanceId: 'a', decision: { ambulance: { id: 'a', same } }, suggestion: { ambulance: { code: 'AMB-2', seconds: 200 } } });
  const [different, equal] = [await decided(false), await decided(true)];
  assert.match(different, /would have chosen AMB-2, about 3 min[\s\S]*Why did you choose differently/);
  assert.match(different, /Which hospital does the patient go to/);
  assert.match(equal, /would have chosen the same ambulance/);
  assert.doesNotMatch(equal, /Why did you/);
});

test('the report warns about small numbers and claims no savings', async () => {
  const trip = {
    status: 'COMPLETED', reassigned: [{}], times: { created: 0, assigned: 10, atPatient: 400, leftScene: 900, atHospital: 1400 }, routes: [{ leg: 'TO_PATIENT', seconds: 300 }, { leg: 'TO_HOSPITAL', seconds: 450 }],
    decision: { ambulance: { id: 'a', same: false, reason: 'habit' }, hospital: { id: 'h', same: true } },
  };
  for (const calls of [[], [trip], [trip, { ...trip, timesEstimated: true }]]) {
    const html = await show('ShadowReport', { report: shadowReport({ calls, missed: [] }) }, 'ShadowNumbers');
    assert.match(html, /too few to judge/);
    assert.match(html, /do not show how much time GoldenHour could save/);
    assert.doesNotMatch(html, /undefined|NaN|null/);
  }
  assert.ok(Object.values(LEFT_OUT).every(Boolean));
});

test('the report shows each urgency, and says when it is too few', async () => {
  const trip = { status: 'COMPLETED', severity: 1, reassigned: [{}], times: { created: 0, assigned: 10, atPatient: 400 }, routes: [{ leg: 'TO_PATIENT', seconds: 300 }], decision: { ambulance: { id: 'a', same: true } } };
  const html = await show('ShadowReport', { report: shadowReport({ calls: [trip], missed: [] }) }, 'ShadowNumbers');
  assert.match(html, /Critical<\/th><td>1<\/td><td>1\.5 min \(1 trip, too few\)<\/td><td>100% \(of 1, too few\)/);
});

test('a critical patient with a basic or unknown ambulance gives a warning, only with real ambulances', async () => {
  const ask = (level, more = {}) => show('EmergencyList', {
    calls: {}, emergencies: [{ ...call, status: 'TO_PATIENT', ambulanceId: 'a', hospitalId: 'h', hospitalName: 'H', ...more }], finished: [], ambulances: [{ ...ambulance, level }], onShow() {}, onAdd() {}, realOnly: true,
  });
  assert.match(await ask('BASIC'), /role="alert">Critical patient, and AMB-1: only basic life support/);
  assert.match(await ask(null), /equipment not known/);
  assert.doesNotMatch(await ask('ADVANCED'), /Check if this ambulance/);
  assert.doesNotMatch(await ask('BASIC', { severity: 3 }), /Check if this ambulance/);
});
