// What people see when real ambulances are used: every time is called an estimate, and no signal is mentioned.

import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { TEXTS } from '../src/driverText.js';

const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
after(() => vite.close());
const show = async (name, props) => renderToStaticMarkup(createElement((await vite.ssrLoadModule(`/src/components/${name}.jsx`)).default, props));

const ambulance = {
  id: 'a', code: 'AMB-1', status: 'TO_PATIENT', emergencyId: 'e', etaSeconds: 157, metersLeft: 900, location: 'GPS', duty: 'ON',
  priority: null, signalNow: null, nextSignal: null, atRed: false, speedKmh: null, free: false,
};
const call = { id: 'e', type: 'other', severity: 1, status: 'TO_PATIENT', ambulanceId: 'a', hospitalName: 'H', reroutes: [{ savedSeconds: 60 }], severityLog: [], position: [0, 0], times: {} };
const finished = [{ id: 'f', type: 'other', realTime: true, secondsAtRed: 0, times: { created: 0, atPatient: 300, atHospital: 900 } }];
const list = (realOnly) => ({ calls: {}, emergencies: [call], finished: realOnly ? finished : [{ ...finished[0], realTime: undefined }], ambulances: [ambulance], onShow() {}, onAdd() {}, realOnly });
const SIGNALS = /signal|green light|red light|at red|corridor|priority/i;

test('staff see an estimate and nothing about signals', async () => {
  const pages = {
    list: await show('EmergencyList', list(true)),
    fleet: await show('FleetList', { ambulances: [ambulance], onFollow() {}, realOnly: true }),
    card: await show('RouteCard', { ambulance, emergencies: [call], junctions: [], onClose() {}, realOnly: true }),
    clock: await show('SimControls', { sim: { clockSeconds: 0, dayType: 'weekday', realOnly: true }, onChange() {} }),
    legend: await show('MapLegend', { layers: { shown: {}, show() {} }, expected: {}, realOnly: true }),
  };
  for (const [name, html] of Object.entries(pages)) assert.doesNotMatch(html, SIGNALS, name);
  for (const name of ['list', 'fleet', 'card', 'clock']) assert.match(pages[name], /estimate/i, name);
  for (const name of ['list', 'fleet', 'card']) {
    assert.match(pages[name], /about 3 min/, name);
    assert.doesNotMatch(pages[name], /2:37/, `${name}: seconds would promise too much`);
  }
});

test('drivers see an estimate in every language and nothing about signals', async () => {
  for (const [language, text] of Object.entries(TEXTS)) {
    const html = await show('DriverJob', { text, job: call, ambulance, realOnly: true });
    assert.ok(html.includes(text.arrivingEstimate(3)), language);
    assert.ok(!html.includes(text.signals), language);
  }
  assert.doesNotMatch(TEXTS.en.lostOnTripReal + TEXTS.en.notEmergency, SIGNALS);
});

test('a normal trip can be closed only with real ambulances, and it asks why', async () => {
  const props = { status: 'TO_HOSPITAL', lost: false, hospital: 'H', onClose() {} };
  assert.match(await show('CloseTrip', { ...props, realOnly: true }), /Close this trip/);
  assert.equal(await show('CloseTrip', props), '');
});

test('the simulation still shows its exact times', async () => {
  const html = await show('EmergencyList', list(false));
  assert.match(html, /2:37/);
  assert.match(html, /Waited at red/);
  assert.doesNotMatch(html, /estimate/i);
});

test('an old or missing bed number is called unknown and never free', async () => {
  const { describeBeds } = await vite.ssrLoadModule('/src/labels.js');
  const now = 1_800_000_000_000;
  const beds = (freeBeds, ago) => describeBeds({ freeBeds, totalBeds: 5, bedsAt: ago === null ? null : now / 1000 - ago }, now);
  assert.equal(beds(3, 120), '3 of 5 free, reported 2 min ago');
  for (const text of [beds(null, null), beds(null, 9000), beds(3, 7300)]) {
    assert.match(text, /^Unknown/);
    assert.doesNotMatch(text, /free/);
  }
  assert.equal(describeBeds({ freeBeds: 3, totalBeds: 5 }), '3 of 5 free', 'the simulation as before');
  assert.match(await show('BedReport', { beds: { freeBeds: null, totalBeds: 5, bedsAt: null }, onReport() {} }), /Unknown/);
});

test('the dispatcher sees what the hospital said, and an unconfirmed bed is never quiet', async () => {
  const calls = { getHospitals() {}, changeHospital() {} };
  const choice = (emergency, realOnly = true) => show('HospitalChoice', { calls, emergency: { id: 'e', hospitalId: 'h', hospitalName: 'H', ...emergency }, realOnly });
  assert.match(await choice({}), /has not answered yet/);
  assert.match(await choice({ bedUnconfirmed: true }), /No free bed is confirmed/);
  assert.match(await choice({ bedUnconfirmed: true, hospitalAnswer: { accepted: true } }), /has accepted/);
  assert.match(await choice({ hospitalAnswer: { accepted: false, reason: 'no_bed' } }), /role="alert".*refused: no free bed/);
  assert.match(await choice({ hospitalName: null, refusals: [{ hospitalName: 'Other' }] }), /Waiting for a suitable.*Refused by: Other/);
  assert.doesNotMatch(await choice({}, false), /answered/, 'simulated hospitals do not answer');
  assert.match(await show('PatientAnswer', { accepted: null, onAnswer() {} }), /Accept.*Refuse/);
});

test('the exact place of a real patient is not on the page until somebody asks for it', async () => {
  const card = await show('HiddenPlace', { id: 'e', onLook() {}, onShow() {} });
  assert.match(card, /Show address and exact place.*Your name is written down/);
  assert.doesNotMatch(card, /Delete/);
  assert.match(await show('HiddenPlace', { id: 'e', onLook() {}, onErase() {}, onShow() {} }), /Delete exact place/);
});
