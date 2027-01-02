// The account of a hospital. Which hospital it is always comes from the login,
// never from the request, so no hospital can reach the data of another one.

import { Router } from 'express';
import { hashPassword } from '../../auth/passwords.js';
import { reportBeds } from '../../core/beds.js';
import { releaseAmbulance } from '../../core/duty.js';
import { answerPatient, REFUSAL_REASONS } from '../../core/hospitalChoice.js';
import { addAmbulance } from '../../core/fleet.js';
import { choosePlan, isExpired, PLANS, requirePlanRoom } from '../../core/plans.js';
import { createNextAmbulance, createNextUser, newBookingCode, newPassword } from '../accounts.js';
import { describe } from '../audit.js';
import { allow } from '../auth.js';
import { HttpError } from '../errors.js';
import { arrivedView, countAssessments, hospitalMap, hospitalOverview, ownAmbulances, severityLogView } from '../hospitalView.js';
import { BEDS, invalidInput, requireObject, requireStartNear, requireWholeNumber } from '../validate.js';

const MAX_DRIVERS = 40; // disabled ones count too
const COUNTED_DAYS = 30;

export function hospitalRoutes({ realOnly = false, area = null, graph, runner, hospitals, ambulances, users, emergencies, sessions, getSnapshot, getTrip }) {
  const router = Router();
  router.use(allow('hospital'));
  const closed = () => new HttpError(410, 'CLOSED', 'This hospital was closed by an administrator');

  /** Its saved record, with the plan. */
  async function requireOwn({ user }) {
    const hospital = (await hospitals.listActive()).find(({ id }) => id === user.hospitalId);
    if (!hospital?.plan) throw closed();
    return hospital;
  }
  const ownFleet = ({ user }) => ownAmbulances(runner.getWorld(), user.hospitalId);

  // Asked every few seconds, so it reads only what is in memory.
  router.get('/', (req, res) => {
    const overview = hospitalOverview(graph, runner.getWorld(), req.user.hospitalId);
    if (!overview) throw closed();
    res.json({ ...overview, realOnly });
  });

  router.get('/account', async (req, res) => {
    const hospital = await requireOwn(req);
    const fleet = ownFleet(req);
    const joined = new Date(hospital.joinedAt);
    const [drivers, assessed, arrived] = await Promise.all([
      users.listDrivers(hospital.id),
      emergencies.listAssessed({ hospitalId: hospital.id, ambulanceIds: fleet.map(({ id }) => id), since: joined, limit: 20 }),
      emergencies.listArrived({ hospitalId: hospital.id, since: joined, limit: 10 }),
    ]);
    const since = new Date(Date.now() - COUNTED_DAYS * 24 * 3600 * 1000);
    const usernames = drivers.map(({ username }) => username);
    const counts = countAssessments(await emergencies.listLogsBy({ usernames, since }), usernames, since);
    const codes = new Map(fleet.map(({ id, code }) => [id, code]));
    res.json({
      username: req.user.username,
      plan: { ...hospital.plan, expired: isExpired(hospital.plan, Date.now()) },
      plans: PLANS,
      countedDays: COUNTED_DAYS,
      drivers: drivers.map(({ id, username, ambulanceId, disabled = false }) => (
        { id, username, ambulanceId, ambulance: codes.get(ambulanceId) ?? null, disabled, ...counts.get(username) }
      )),
      arrived: arrivedView(arrived, fleet),
      severityLog: severityLogView(assessed, fleet),
    });
  });

  // Also with an unchanged number: it then counts as confirmed again.
  router.post('/beds', (req, res) => {
    const body = requireObject(req.body, ['freeBeds', 'freeIcuBeds']);
    const freeBeds = requireWholeNumber(body.freeBeds, 'freeBeds', BEDS);
    const freeIcuBeds = body.freeIcuBeds == null ? null : requireWholeNumber(body.freeIcuBeds, 'freeIcuBeds', BEDS);
    const { hospitalId } = req.user;
    if (!runner.getWorld().hospitals.some(({ id }) => id === hospitalId)) throw closed();
    describe(res, null, { freeBeds, ...(freeIcuBeds !== null && { freeIcuBeds }) });
    runner.change((world) => reportBeds(world, hospitalId, freeBeds, freeIcuBeds));
    res.status(204).end();
  });

  router.post('/patients/:id/answer', (req, res) => {
    const { accept, reason } = requireObject(req.body, ['accept', 'reason']);
    if (typeof accept !== 'boolean') throw invalidInput('accept must be true or false');
    if (accept ? reason !== undefined : !REFUSAL_REASONS.includes(reason)) throw invalidInput(`A refusal needs a reason: ${REFUSAL_REASONS.join(', ')}`);
    const { username: by, hospitalId } = req.user;
    describe(res, req.params.id, { accept, ...(reason && { reason }) });
    runner.change((world) => answerPatient(world, { emergencyId: req.params.id, hospitalId, accept, reason, by }));
    res.status(204).end();
  });

  // The public page on which patients of this hospital ask for an ambulance. Only in the simulation.
  const requireSimulation = () => { if (realOnly) throw new HttpError(409, 'REAL_ONLY', 'This exists only in the simulation'); };
  router.get('/booking', async (req, res) => {
    const { bookingCode = null } = await requireOwn(req);
    res.json({ code: realOnly ? null : bookingCode });
  });
  /** A first link, or a new one. The old one does not work from then on. */
  router.post('/booking', async (req, res) => {
    requireSimulation();
    requireObject(req.body, []);
    const { id } = await requireOwn(req);
    const bookingCode = newBookingCode();
    await hospitals.update(id, { bookingCode });
    res.status(201).json({ code: bookingCode });
  });

  // The ambulances on the way to this hospital, with their roads and the simulated signals. The page asks about once a second.
  router.get('/map', (req, res) => {
    requireSimulation();
    const view = hospitalMap(graph, runner.getWorld(), req.user.hospitalId, { snapshot: getSnapshot?.().payload, getTrip });
    if (!view) throw closed();
    res.json({ ...view, mapFile: area?.graphFileId ?? null }); // another one: the page has to load the roads again
  });

  router.post('/plan', async (req, res) => {
    const { plan } = requireObject(req.body, ['plan']);
    if (typeof plan !== 'string' || !Object.hasOwn(PLANS, plan)) throw invalidInput(`plan must be one of ${Object.keys(PLANS).join(', ')}`);
    const { id } = await requireOwn(req);
    await hospitals.update(id, { plan: choosePlan(plan, Date.now()) });
    describe(res, null, { plan });
    res.status(204).end();
  });

  router.post('/ambulances', async (req, res) => {
    const { position } = requireObject(req.body, ['position']);
    const node = requireStartNear(graph, area, position);
    const { id: hospitalId, plan } = await requireOwn(req);
    requirePlanRoom(plan, ownFleet(req).length, Date.now());
    const { id, code } = await createNextAmbulance(ambulances, { homeNodeId: node.id, hospitalId });
    try {
      await endOldLogins([id]);
      runner.change((world) => {
        // Again, because another request may have used the last place in the meantime.
        requirePlanRoom(plan, ownAmbulances(world, hospitalId).length, Date.now());
        return addAmbulance(graph, world, { id, code, nodeId: node.id, hospitalId, duty: 'NEW' });
      });
    } catch (error) {
      await ambulances.update(id, { active: false });
      throw error;
    }
    describe(res, code);
    res.status(201).json({ id, code });
  });

  /** A code can be used again after an ambulance was retired. Its old drivers must not come along. */
  async function endOldLogins(ambulanceIds) {
    for (const user of await users.disableFor({ ambulanceIds })) sessions.end(user);
  }

  router.post('/drivers', async (req, res) => {
    const { ambulanceId } = requireObject(req.body, ['ambulanceId']);
    const { id: hospitalId } = await requireOwn(req);
    const ambulance = ownFleet(req).find(({ id }) => id === ambulanceId);
    if (!ambulance) throw new HttpError(404, 'NOT_FOUND', 'You have no ambulance with that id');
    if ((await users.listDrivers(hospitalId)).length >= MAX_DRIVERS) {
      throw new HttpError(409, 'TOO_MANY', `A hospital can have ${MAX_DRIVERS} driver logins`);
    }
    const password = newPassword();
    const { username } = await createNextUser(users, (n) => `${ambulance.code.replace('-', '').toLowerCase()}-${n}`, {
      role: 'driver', hospitalId, ambulanceId, passwordHash: await hashPassword(password),
    });
    describe(res, username);
    res.status(201).json({ username, password }); // shown once, because only the hash is saved
  });

  async function changeDriver(req, changes) {
    const { id: hospitalId } = await requireOwn(req);
    const driver = await users.updateDriver(req.params.id, hospitalId, changes);
    if (!driver) throw new HttpError(404, 'NOT_FOUND', 'You have no driver with that id');
    sessions.end(driver);
    return driver;
  }

  router.patch('/drivers/:id', async (req, res) => {
    const { disabled } = requireObject(req.body, ['disabled']);
    if (typeof disabled !== 'boolean') throw invalidInput('disabled must be true or false');
    const { ambulanceId, username } = await changeDriver(req, { disabled });
    describe(res, username, { disabled });
    if (disabled && ownFleet(req).some(({ id }) => id === ambulanceId)) {
      // Nobody may be driving any more, so the next driver has to confirm the ambulance again.
      runner.change((world) => releaseAmbulance(world, ambulanceId));
      const { duty, mode } = ownFleet(req).find(({ id }) => id === ambulanceId);
      await ambulances.update(ambulanceId, { duty, mode });
    }
    res.status(204).end();
  });

  router.post('/drivers/:id/password', async (req, res) => {
    requireObject(req.body, []);
    const password = newPassword();
    const { username } = await changeDriver(req, { passwordHash: await hashPassword(password) });
    describe(res, username);
    res.json({ username, password });
  });

  return router;
}
