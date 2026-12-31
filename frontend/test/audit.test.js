import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACTIONS } from '../../backend/src/http/auditActions.js';
import { auditDetails, auditText } from '../src/auditText.js';

test('every action of the backend has words', () => {
  for (const action of ['login', 'login.failed', 'login.wrongCode', 'logout', 'twoFactor.on', 'patient.view', ...ACTIONS.map(([, , name]) => name).filter(Boolean)]) {
    assert.notEqual(auditText({ action, target: 'X' }), action);
  }
  assert.equal(auditText({ action: 'ambulance.add', target: 'AMB-7' }), 'Added ambulance AMB-7');
  assert.equal(auditText({ action: 'PUT /new', target: null }), 'PUT /new');
});

test('details are readable', () => {
  assert.equal(auditDetails({ totalBeds: 5, disabled: true, green: [30, 20] }), 'total beds: 5 · disabled: yes · green: 30, 20');
  assert.equal(auditDetails(null), '');
});
