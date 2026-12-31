// What a driver can do: set up the ambulance, go on duty, and act during a trip. The ambulance always comes from the
// login, never from the request, so a driver cannot act for another one.

import { Router } from 'express';
import { assessPatient, CRITICAL_REASONS } from '../../core/condition.js';
import { confirmAmbulance, loseLocation, setDuty, startGps, useDemo, usePhone } from '../../core/duty.js';
import { moveByGps, startFoundPatient } from '../../core/engine.js';
import { isInside, serviceAreaOf } from '../../core/routing/nearby.js';
import { finishStep } from '../../core/gps.js';
import { answerOffer, DECLINE_REASONS } from '../../core/offers.js';
import { IGNORED } from '../../core/gpsQuality.js';
import { isPushAddress } from '../../sim/push.js';
import { createStaleTimers } from '../../sim/staleTimers.js';
import { allow } from '../auth.js';
import { HttpError } from '../errors.js';
import { invalidInput, requireEmergencyDetails, requireNodeNear, requireObject, requirePosition, requireRoomForEmergency, requireSeverity } from '../validate.js';

function requireReason(reason = null) {
  if (reason !== null && !CRITICAL_REASONS.includes(reason)) {
    throw invalidInput(`reason must be one of ${CRITICAL_REASONS.join(', ')}`);
  }
  return reason;
}

const MAX_SPEED_MPS = 100;

/** A phone without network keeps what the driver pressed. Counted with the clock of the phone alone. */
function requireAgo(agoSeconds = 0) {
  if (!Number.isFinite(agoSeconds) || agoSeconds < 0 || agoSeconds > 24 * 3600) throw invalidInput('agoSeconds must be from 0 to 86400');
  return agoSeconds;
}

/**
 * How good a reading is. The age is counted with the clock of the phone alone, because that clock can be wrong.
 * @param {boolean} needed  real ambulances need it; in the simulation an older page may leave it out
 */
function requireQuality({ accuracy, sequence, capturedAt, sentAt, speed = null, heading = null }, needed) {
  if (!needed && [accuracy, sequence, capturedAt, sentAt].every((value) => value === undefined)) return {};
  if (!Number.isFinite(accuracy) || accuracy < 0) throw invalidInput('accuracy must be a number of metres');
  for (const [field, value] of Object.entries({ sequence, capturedAt, sentAt })) {
    if (!Number.isSafeInteger(value) || value < 0) throw invalidInput(`${field} must be a whole number`);
  }
  if (speed !== null && (!Number.isFinite(speed) || speed < 0 || speed > MAX_SPEED_MPS)) throw invalidInput(`speed must be from 0 to ${MAX_SPEED_MPS} metres a second`);
  if (heading !== null && (!Number.isFinite(heading) || heading < 0 || heading > 360)) throw invalidInput('heading must be from 0 to 360');
  const ageSeconds = (sentAt - capturedAt) / 1000;
  return { source: 'PHONE', accuracy, sequence, capturedAt, ageSeconds, heardAt: Date.now() - Math.max(0, ageSeconds) * 1000, speedKmh: speed === null ? null : speed * 3.6, heading };
}

export function driverRoutes({ graph, runner, emergencies, ambulances, hospitals, phoneStaleMs, serviceArea = serviceAreaOf(graph), trackers, crewContact = {}, realOnly = false, waitUntilSaved = async () => true }) {
  const router = Router();
  router.use(allow('driver'));
  const signature = ({ user }) => ({ ambulanceId: user.ambulanceId, by: user.username, at: new Date().toISOString() });

  const live = (id) => runner.getWorld().ambulances.find((item) => item.id === id);
  const phones = createStaleTimers({ staleMs: phoneStaleMs, onStale(id) {
    try {
      pausePhone(id);
    } catch (error) {
      if (error.code !== 'STANDBY') throw error;
      phones.touch(id); // nothing may change right now, so look again later
    }
  } });

  function pausePhone(id) {
    phones.clear(id);
    if (live(id)) runner.change((world) => loseLocation(world, id));
  }

  /**
   * Changes the ambulance of this driver. Duty and mode are saved, so that a
   * restart never puts an ambulance back to work. Its place is never saved.
   */
  async function changeOwn({ user: { ambulanceId: id } }, makeChange) {
    const before = live(id);
    runner.change((world) => makeChange(world, id)); // refuses if there is no such ambulance
    const { duty, mode, radio = false } = live(id);
    if (duty !== before.duty || mode !== before.mode || radio !== (before.radio ?? false)) await ambulances.update(id, { duty, mode, ...(radio !== (before.radio ?? false) && { radio }) });
  }

  /** Two sources at once would make the ambulance jump. */
  function requireNoTracker(id) {
    if (trackers.has(id)) throw new HttpError(409, 'HAS_TRACKER', 'The tracker of the vehicle sends its place');
  }

  router.get('/ambulance', async (req, res) => {
    const [fleet, list] = await Promise.all([ambulances.listActive(), hospitals.listActive()]);
    const own = fleet.find(({ id }) => id === req.user.ambulanceId);
    if (!own) throw new HttpError(404, 'NOT_FOUND', 'Your ambulance is out of service');
    res.json({ hasTracker: trackers.has(own.id), code: own.code, hospitalName: list.find(({ id }) => id === own.hospitalId)?.name ?? null, serviceArea });
  });

  // How this phone can be woken for a call, and whom to phone. Empty in the simulation.
  const { pushKey = null, subscriptions, dispatchPhone = null } = crewContact;
  router.get('/contact', (req, res) => res.json({ pushKey, dispatchPhone }));

  router.post('/push', async (req, res) => {
    const { endpoint } = requireObject(req.body, ['endpoint']);
    if (!isPushAddress(endpoint)) throw invalidInput('endpoint must be the address of a known push service');
    if (!pushKey) throw new HttpError(409, 'NO_PUSH', 'Alerts to a locked phone are not set up here');
    await subscriptions.save({ endpoint, userId: req.user.id, ambulanceId: req.user.ambulanceId });
    res.status(204).end();
  });

  router.post('/push/stop', async (req, res) => {
    requireObject(req.body, []);
    if (pushKey) await subscriptions.removeUsers([req.user.id]);
    res.status(204).end();
  });

  router.post('/confirm', async (req, res) => {
    requireObject(req.body, []);
    await changeOwn(req, confirmAmbulance);
    res.status(204).end();
  });

  // DEMO: the simulator drives, from `position` if there is one. GPS: sent again and again by the phone.
  router.post('/location', async (req, res) => {
    const { mode, position, ...quality } = requireObject(req.body, ['mode', 'position', 'accuracy', 'sequence', 'capturedAt', 'sentAt', 'speed', 'heading']);
    const { ambulanceId } = req.user;
    requireNoTracker(ambulanceId);
    if (mode === 'DEMO') {
      if (realOnly) throw new HttpError(409, 'REAL_ONLY', 'Only the location of a phone is allowed here');
      const nodeId = position === undefined ? null : requireNodeNear(graph, position, 'position').id;
      await changeOwn(req, (world, id) => useDemo(graph, world, id, nodeId));
      phones.clear(ambulanceId);
    } else if (mode === 'GPS') {
      requirePosition(position, 'position');
      // A free ambulance outside is nobody's business. During a trip it must not get lost.
      if (!live(ambulanceId)?.emergencyId && !isInside(serviceArea, position)) {
        throw new HttpError(400, 'OUTSIDE_AREA', 'This place is outside the area of this service');
      }
      const reading = requireQuality(quality, realOnly);
      const move = live(ambulanceId)?.mode === 'GPS' ? moveByGps : startGps;
      let ignored;
      await changeOwn(req, (world, id) => {
        const result = move(graph, world, id, position, reading);
        ignored = result.ignored;
        return result;
      });
      if (ignored) { // the phone has to get better before the timer ends, or its place is lost
        res.json({ ignored, message: IGNORED[ignored] });
        return;
      }
      phones.touch(ambulanceId);
    } else {
      throw invalidInput('mode must be DEMO or GPS');
    }
    res.status(204).end();
  });

  router.post('/location/stop', (req, res) => {
    requireObject(req.body, []);
    requireNoTracker(req.user.ambulanceId);
    pausePhone(req.user.ambulanceId);
    res.status(204).end();
  });

  router.post('/duty', async (req, res) => {
    const { onDuty } = requireObject(req.body, ['onDuty']);
    if (typeof onDuty !== 'boolean') throw invalidInput('onDuty must be true or false');
    await changeOwn(req, (world, id) => setDuty(world, id, onDuty));
    res.status(204).end();
  });

  router.post('/condition', (req, res) => {
    const { emergencyId, severity, reason } = requireObject(req.body, ['emergencyId', 'severity', 'reason', 'agoSeconds']);
    const agoSeconds = realOnly ? requireAgo(req.body.agoSeconds) : 0;
    if (typeof emergencyId !== 'string') throw invalidInput('emergencyId must be a text');
    const change = { emergencyId, severity: requireSeverity(severity), reason: requireReason(reason), agoSeconds, ...signature(req), at: new Date(Date.now() - agoSeconds * 1000).toISOString() };
    runner.change((world) => assessPatient(world, change));
    res.status(204).end();
  });

  // Real crews say if they take a call, see core/offers.js.
  router.post('/answer', async (req, res) => {
    const { emergencyId, accept, reason } = requireObject(req.body, ['emergencyId', 'accept', 'reason']);
    if (typeof emergencyId !== 'string') throw invalidInput('emergencyId must be a text');
    if (typeof accept !== 'boolean') throw invalidInput('accept must be true or false');
    if (!accept && !DECLINE_REASONS.includes(reason)) throw invalidInput(`reason must be one of ${DECLINE_REASONS.join(', ')}`);
    const { ambulanceId, username: by } = req.user;
    runner.change((world) => answerOffer(world, { emergencyId, ambulanceId, accept, reason, by }));
    if (live(ambulanceId).radio) await changeOwn(req, (world, id) => usePhone(world, id)); // so this crew does have a phone
    res.status(204).end();
  });

  // The driver confirms the step that the page shows: with the patient, leaving, or at the hospital.
  router.post('/step', (req, res) => {
    const { status, emergencyId, agoSeconds } = requireObject(req.body, ['status', 'emergencyId', 'agoSeconds']);
    if (emergencyId !== undefined && typeof emergencyId !== 'string') throw invalidInput('emergencyId must be a text');
    if (!['TO_PATIENT', 'ON_SCENE', 'TO_HOSPITAL'].includes(status)) throw invalidInput('status must be the current step');
    runner.change((world) => finishStep(graph, world, { ambulanceId: req.user.ambulanceId, status, emergencyId, agoSeconds: realOnly ? requireAgo(agoSeconds) : 0 }));
    res.status(204).end();
  });

  router.post('/found-patient', async (req, res) => {
    const body = requireObject(req.body, ['type', 'severity', 'reason']);
    const patient = { ...requireEmergencyDetails(body), reason: requireReason(body.reason), ...signature(req) };
    requireRoomForEmergency(runner.getWorld());
    const id = emergencies.newId();
    runner.change((world) => startFoundPatient(graph, world, { id, ...patient }));
    await waitUntilSaved(id); // if it fails, the staff sees a warning on the live map
    res.status(204).end();
  });

  return router;
}
