// Admin changes to ambulances and hospitals. Each change goes to both the
// database (for the next start) and the live simulation (for right now).

import { Router } from 'express';
import { hashPassword } from '../../auth/passwords.js';
import { bedView } from '../../core/beds.js';
import { isLost, setDuty } from '../../core/duty.js';
import { repositionAmbulance } from '../../core/engine.js';
import { isTrackerId } from '../../core/trackerReading.js';
import {
  addAmbulance, addHospital, moveAmbulance, removeAmbulance, removeHospital, setLevel, updateHospital,
} from '../../core/fleet.js';
import { LEVELS } from '../../core/suitability.js';
import { isPhoneNumber } from '../../config.js';
import { newBookingCode, newPassword } from '../accounts.js';
import { describe } from '../audit.js';
import { allow } from '../auth.js';
import { HttpError } from '../errors.js';
import { hideBeds, scopeOf } from '../scope.js';
import {
  BEDS, invalidInput, requireHospitalDetails, requireObject, requireSpecialties, requireStartNear, requireWholeNumber,
} from '../validate.js';

const notFound = (what) => new HttpError(404, 'NOT_FOUND', `No active ${what} has that id`);

export function fleetRoutes({ area = null, graph, runner, ambulances, hospitals, users, sessions, trackers, trackerSecret = null, crewContact = {}, realOnly = false }) {
  const router = Router();
  const adminOnly = allow('admin');

  function requireLive(list, id, what) {
    const item = runner.getWorld()[list].find((each) => each.id === id);
    if (!item) throw notFound(what);
    return item;
  }

  router.get('/ambulances', allow('admin', 'dispatcher'), async (req, res) => {
    const own = scopeOf(req.user);
    res.json((await ambulances.listActive()).filter(({ hospitalId }) => !own || hospitalId === own));
  });

  router.post('/ambulances', adminOnly, async (req, res) => {
    const { code, position } = requireObject(req.body, ['code', 'position']);
    if (typeof code !== 'string' || !/^AMB-[1-9]\d{0,2}$/.test(code)) throw invalidInput('code must look like AMB-7');
    const node = requireStartNear(graph, area, position);
    const start = realOnly ? { duty: 'NEW', mode: null } : { duty: 'SIMULATED', mode: 'DEMO' };
    const ambulance = await ambulances.create({ code, homeNodeId: node.id, ...start });
    // A code that was used before still belongs to its hospital.
    if (!ambulance) throw new HttpError(409, 'CODE_TAKEN', `${code} is already in use`);
    runner.change((world) => addAmbulance(graph, world, { id: ambulance.id, code, nodeId: node.id, hospitalId: ambulance.hospitalId, ...start }));
    describe(res, code);
    res.status(201).json(ambulance);
  });

  router.patch('/ambulances/:id', adminOnly, async (req, res) => {
    const { position } = requireObject(req.body, ['position']);
    const node = requireStartNear(graph, area, position);
    const { id, code } = requireLive('ambulances', req.params.id, 'ambulance');
    describe(res, code);
    runner.change((world) => moveAmbulance(graph, world, id, node.id)); // refuses if it is on a trip
    res.json(await ambulances.update(id, { homeNodeId: node.id }));
  });

  // Unlike PATCH, this makes the ambulance drive there, and its home stays the same.
  router.post('/ambulances/:id/reposition', allow('admin', 'dispatcher'), (req, res) => {
    const { nodeId } = requireObject(req.body, ['nodeId']);
    if (typeof nodeId !== 'string' || !graph.nodes.has(nodeId)) throw invalidInput('nodeId must be a place on the map');
    const { id, code } = requireLive('ambulances', req.params.id, 'ambulance');
    describe(res, code);
    runner.change((world) => repositionAmbulance(graph, world, id, nodeId));
    res.status(204).end();
  });

  router.delete('/ambulances/:id', adminOnly, async (req, res) => {
    const { id, code } = requireLive('ambulances', req.params.id, 'ambulance');
    describe(res, code);
    runner.change((world) => removeAmbulance(world, id));
    await ambulances.update(id, { active: false, trackerId: null, alertPhone: null, level: null }); // kept, because old trips refer to it. A new vehicle can get its code
    trackers.forget(id);
    crewContact.setPhone?.(id, null);
    res.status(204).end();
  });

  // Also the ones that send places but belong to no ambulance yet, so that an admin can choose instead of type.
  router.get('/trackers', adminOnly, (req, res) => {
    res.json({ enabled: realOnly && trackerSecret !== null, realOnly, sms: crewContact.smsProvider ?? null, trackers: trackers.list() });
  });

  router.post('/ambulances/:id/tracker', adminOnly, async (req, res) => {
    const { trackerId } = requireObject(req.body, ['trackerId']);
    if (trackerId !== null && !isTrackerId(trackerId)) throw invalidInput('trackerId must have 4 to 40 letters, digits or -, or be null');
    if (!realOnly) throw new HttpError(409, 'REAL_ONLY', 'Trackers are only for real ambulances');
    const { id, code } = requireLive('ambulances', req.params.id, 'ambulance');
    describe(res, code, { tracker: trackerId ?? 'none' });
    await trackers.pair(id, trackerId);
    res.status(204).end();
  });

  // The phone that lies in the vehicle. It gets an SMS when the crew does not answer a call.
  router.post('/ambulances/:id/phone', adminOnly, async (req, res) => {
    const { number } = requireObject(req.body, ['number']);
    if (number !== null && !isPhoneNumber(number)) throw invalidInput('number must be a phone number or null');
    if (!realOnly) throw new HttpError(409, 'REAL_ONLY', 'This is only for real ambulances');
    const { id, code } = requireLive('ambulances', req.params.id, 'ambulance');
    describe(res, code);
    await ambulances.update(id, { alertPhone: number });
    crewContact.setPhone?.(id, number);
    res.status(204).end();
  });

  // Basic or advanced life support. The program never decides by it, it only shows it.
  router.post('/ambulances/:id/level', adminOnly, async (req, res) => {
    const { level } = requireObject(req.body, ['level']);
    if (level !== null && !LEVELS.includes(level)) throw invalidInput(`level must be ${LEVELS.join(', ')} or null`);
    if (!realOnly) throw new HttpError(409, 'REAL_ONLY', 'This is only for real ambulances');
    const { id, code } = requireLive('ambulances', req.params.id, 'ambulance');
    describe(res, code, { level: level ?? 'unknown' });
    await ambulances.update(id, { level });
    runner.change((world) => setLevel(world, id, level));
    res.status(204).end();
  });

  // With a tracker no driver is logged in, so somebody else has to say if there is a crew.
  router.post('/ambulances/:id/duty', allow('admin', 'dispatcher'), async (req, res) => {
    const { onDuty } = requireObject(req.body, ['onDuty']);
    if (typeof onDuty !== 'boolean') throw invalidInput('onDuty must be true or false');
    const ambulance = requireLive('ambulances', req.params.id, 'ambulance');
    const { id, code } = ambulance;
    if (scopeOf(req.user) && ambulance.hospitalId !== scopeOf(req.user)) throw notFound('ambulance');
    describe(res, code, { onDuty });
    if (!trackers.has(id)) throw new HttpError(409, 'NO_TRACKER', 'Its driver goes on duty on the phone');
    if (onDuty && isLost(ambulance)) throw new HttpError(409, 'NO_PLACE', 'The tracker of this ambulance sends no place');
    runner.change((world) => setDuty(world, id, onDuty, true));
    await ambulances.update(id, { radio: onDuty, duty: runner.getWorld().ambulances.find((item) => item.id === id).duty });
    res.status(204).end();
  });

  // Bed counts change during a run, so take them from the live simulation.
  router.get('/hospitals', allow('admin', 'dispatcher'), async (req, res) => {
    const world = runner.getWorld();
    const live = new Map(world.hospitals.map((hospital) => [hospital.id, bedView(world, hospital)]));
    const list = await hospitals.listActive();
    res.json(hideBeds(req.user, list.map((hospital) => ({ ...hospital, ...live.get(hospital.id) })), ({ id }) => id));
  });

  router.post('/hospitals', adminOnly, async (req, res) => {
    const body = requireObject(req.body, ['name', 'position', 'specialties', 'totalBeds']);
    const details = requireHospitalDetails(graph, body);
    const hospital = await hospitals.create(details);
    if (!hospital) throw new HttpError(409, 'NAME_TAKEN', `${details.name} already exists`);
    runner.change((world) => addHospital(graph, world, { ...details, id: hospital.id }));
    describe(res, details.name);
    res.status(201).json(hospital);
  });

  router.patch('/hospitals/:id', adminOnly, async (req, res) => {
    const body = requireObject(req.body, ['specialties', 'totalBeds', 'freeBeds']);
    if (Object.keys(body).length === 0) throw invalidInput('Send specialties, totalBeds or freeBeds');
    const changes = {};
    if (body.specialties !== undefined) changes.specialties = requireSpecialties(body.specialties);
    for (const field of ['totalBeds', 'freeBeds']) {
      if (body[field] !== undefined) changes[field] = requireWholeNumber(body[field], field, BEDS);
    }
    const { id, name } = requireLive('hospitals', req.params.id, 'hospital');
    describe(res, name, changes);
    runner.change((world) => updateHospital(world, id, changes));
    res.json(await hospitals.update(id, changes));
  });

  // For a hospital that forgot its password. Its open logins end at once.
  // For a hospital without a login of its own, such as the built-in ones.
  router.post('/hospitals/:id/booking', adminOnly, async (req, res) => {
    requireObject(req.body, []);
    if (realOnly) throw new HttpError(409, 'REAL_ONLY', 'This exists only in the simulation');
    const { name } = requireLive('hospitals', req.params.id, 'hospital');
    const bookingCode = newBookingCode();
    await hospitals.update(req.params.id, { bookingCode });
    describe(res, name);
    res.status(201).json({ code: bookingCode });
  });

  router.post('/hospitals/:id/password', adminOnly, async (req, res) => {
    requireObject(req.body, []);
    const { id, name } = requireLive('hospitals', req.params.id, 'hospital');
    describe(res, name);
    const password = newPassword();
    const account = await users.updateHospitalAccount(id, { passwordHash: await hashPassword(password) });
    if (!account) throw new HttpError(404, 'NOT_FOUND', 'This hospital has no login');
    sessions.end(account);
    res.json({ username: account.username, password }); // shown once, because only the hash is saved
  });

  router.delete('/hospitals/:id', adminOnly, async (req, res) => {
    const { id, name } = requireLive('hospitals', req.params.id, 'hospital');
    describe(res, name);
    runner.change((world) => removeHospital(world, id));
    await hospitals.update(id, { active: false });
    res.status(204).end();
  });

  return router;
}
