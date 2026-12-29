// What a driver can do during a trip. The ambulance always comes from the
// login, never from the request, so a driver cannot act for another one.

import { Router } from 'express';
import { assessPatient, CRITICAL_REASONS } from '../../core/condition.js';
import { startFoundPatient } from '../../core/engine.js';
import { allow } from '../auth.js';
import { invalidInput, requireEmergencyDetails, requireObject, requireRoomForEmergency, requireSeverity } from '../validate.js';

function requireReason(reason = null) {
  if (reason !== null && !CRITICAL_REASONS.includes(reason)) {
    throw invalidInput(`reason must be one of ${CRITICAL_REASONS.join(', ')}`);
  }
  return reason;
}

export function driverRoutes({ graph, runner, emergencies }) {
  const router = Router();
  router.use(allow('driver'));
  const signature = ({ user }) => ({ ambulanceId: user.ambulanceId, by: user.username, at: new Date().toISOString() });

  router.post('/condition', (req, res) => {
    const { emergencyId, severity, reason } = requireObject(req.body, ['emergencyId', 'severity', 'reason']);
    if (typeof emergencyId !== 'string') throw invalidInput('emergencyId must be a text');
    const change = { emergencyId, severity: requireSeverity(severity), reason: requireReason(reason), ...signature(req) };
    runner.change((world) => assessPatient(world, change));
    res.status(204).end();
  });

  router.post('/found-patient', (req, res) => {
    const body = requireObject(req.body, ['type', 'severity', 'reason']);
    const patient = { ...requireEmergencyDetails(body), reason: requireReason(body.reason), ...signature(req) };
    requireRoomForEmergency(runner.getWorld());
    runner.change((world) => startFoundPatient(graph, world, { id: emergencies.newId(), ...patient }));
    res.status(204).end();
  });

  return router;
}
