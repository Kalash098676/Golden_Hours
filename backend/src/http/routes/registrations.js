// A hospital asks to join with its ambulances. Nothing changes in the
// simulation until an admin approves the request.

import { createHash, randomBytes } from 'node:crypto';
import { Router } from 'express';
import { hashPassword } from '../../auth/passwords.js';
import { boxAround, isInArea } from '../../areas/geometry.js';
import { waitsForAdmin } from '../../areas/manager.js';
import { distanceMeters } from '../../core/geo.js';
import { addAmbulance, addHospital } from '../../core/fleet.js';
import { startPlan } from '../../core/plans.js';
import { createNextAmbulance, createNextUser, newBookingCode } from '../accounts.js';
import { describe } from '../audit.js';
import { allow } from '../auth.js';
import { HttpError } from '../errors.js';
import { createLimiter } from '../rateLimit.js';
import { invalidInput, requireHospitalDetails, requireNodeNear, requireObject, requirePosition } from '../validate.js';

const MAX_AMBULANCES = 5;
const MAX_PENDING = 20;
const MIN_RADIUS_KM = 1;
const NEAR_M = 5000;

// Only the hash is stored, so a stolen database opens nobody's status page.
const hashCode = (code) => createHash('sha256').update(code).digest('hex');
const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();

/** Another hospital with this name so close would only confuse people. In two cities it is fine. */
const isSame = (name, position) => (other) => sameName(name, other.name) && (!position || !other.position || distanceMeters(position, other.position) < NEAR_M);

/**
 * For anyone, without a login.
 * @param {object} [deps.ownAreas]  { maxRadiusKm }: each hospital gets an area of its own. Without it, it joins the built-in one
 */
export function registrationRoutes({ graph, runner, registrations, areaRecords, ownAreas = null }) {
  const router = Router();
  const places = graph.junctions.list.map(({ id, name, position }) => ({ id, name, position }));
  // Counted for all visitors together, because it protects the one list that an admin has to read.
  const limiter = createLimiter({ max: 20, windowMs: 3600 * 1000 });

  router.get('/places', (req, res) => res.json(places));
  router.get('/options', (req, res) => res.json({ ownArea: ownAreas !== null, maxRadiusKm: ownAreas?.maxRadiusKm ?? null, maxAmbulances: MAX_AMBULANCES }));

  /** Where an ambulance starts. On which road that is turns out when the map is built. */
  function readStarts(body, hospital) {
    if (!ownAreas) return { starts: body.ambulances.map((position) => ({ homeNodeId: requireNodeNear(graph, position, 'position').id })) };
    const { radiusKm } = body;
    const { maxRadiusKm } = ownAreas;
    if (typeof radiusKm !== 'number' || !(radiusKm >= MIN_RADIUS_KM) || radiusKm > maxRadiusKm) throw invalidInput(`radiusKm must be a number from ${MIN_RADIUS_KM} to ${maxRadiusKm}`);
    const area = { centre: hospital.position, radiusKm, bbox: boxAround(hospital.position, radiusKm) };
    const starts = body.ambulances.map((position) => {
      if (!isInArea(area, requirePosition(position, 'position'))) throw new HttpError(400, 'OUTSIDE_AREA', 'Each ambulance has to start inside the service area');
      return { position };
    });
    return { starts, radiusKm };
  }

  router.post('/', async (req, res) => {
    const body = requireObject(req.body, ['name', 'position', 'specialties', 'totalBeds', 'ambulances', 'password', ...(ownAreas ? ['radiusKm'] : [])]);
    const hospital = requireHospitalDetails(ownAreas ? null : graph, body);
    if (!Array.isArray(body.ambulances) || body.ambulances.length < 1 || body.ambulances.length > MAX_AMBULANCES) {
      throw invalidInput(`Register 1 to ${MAX_AMBULANCES} ambulances`);
    }
    const { starts, radiusKm } = readStarts(body, hospital);
    const { password } = body;
    if (typeof password !== 'string' || password.length < 8 || password.length > 200) {
      throw invalidInput('The password needs 8 to 200 characters');
    }

    if (limiter.isBlocked('all')) throw new HttpError(429, 'TOO_MANY', 'Too many registrations at the moment. Try again in an hour.');
    limiter.add('all');
    const pending = await registrations.listPending();
    if (pending.length >= MAX_PENDING) throw new HttpError(429, 'TOO_MANY', 'Too many requests are waiting. Try again later.');
    // A hospital whose map has failed may try again with another place.
    const withArea = ownAreas ? (await areaRecords.listAll()).filter(({ builtIn, status }) => !builtIn && status !== 'FAILED').map(({ name, centre }) => ({ name, position: centre })) : [];
    const known = [...runner.getWorld().hospitals, ...pending.map((item) => item.hospital), ...withArea];
    if (known.some(isSame(hospital.name, ownAreas && hospital.position))) {
      throw new HttpError(409, 'NAME_TAKEN', `${hospital.name} is already registered or waiting for approval`);
    }

    const code = randomBytes(18).toString('base64url');
    await registrations.create({ hospital, ambulances: starts, ...(radiusKm && { radiusKm }), passwordHash: await hashPassword(password), codeHash: hashCode(code) });
    res.status(201).json({ code });
  });

  // The code comes in the body, because addresses end up in logs.
  router.post('/status', async (req, res) => {
    const { code } = requireObject(req.body, ['code']);
    if (typeof code !== 'string' || code.length > 50) throw invalidInput('code must be the text from the link');
    const found = await registrations.findByCodeHash(hashCode(code));
    if (!found) throw new HttpError(404, 'NOT_FOUND', 'No registration belongs to this link');
    const { status, hospital, ambulances, username = null, areaId = null } = found;
    const area = areaId && await areaRecords.findById(areaId);
    res.json({
      status: status === 'APPROVING' ? 'PENDING' : status, name: hospital.name, ambulanceCount: ambulances.length, username,
      ...(area && { map: { status: area.status, error: area.error, roadCount: area.roadCount, signalCount: area.signalCount, waitsForAdmin: waitsForAdmin(area) } }),
    });
  });
  return router;
}

/** For admins. */
/** @param {(areaId: string) => object} [deps.reposOf]  the repositories of an area that is made here */
export function registrationAdminRoutes({ graph, runner, registrations, hospitals, ambulances, users, sessions, areaRecords, reposOf, onNewArea = () => {} }) {
  const router = Router();
  const adminOnly = allow('admin');
  const gone = () => new HttpError(404, 'NOT_FOUND', 'This request is no longer waiting');

  router.get('/', adminOnly, async (req, res) => res.json(await registrations.listPending()));

  /** A new area with one hospital. Its people can log in at once, and see the map when it is built. */
  async function makeArea(request, undo) {
    const { hospital: details, ambulances: starts, radiusKm } = request;
    const id = areaRecords.newId();
    const own = reposOf(id);
    const now = Date.now();
    const hospital = await own.hospitals.create({ ...details, plan: startPlan('trial', now), bookingCode: newBookingCode(), joinedAt: new Date(now).toISOString() });
    undo.push(() => own.hospitals.update(hospital.id, { active: false }));
    for (const { position } of starts) {
      const ambulance = await createNextAmbulance(own.ambulances, { position, hospitalId: hospital.id });
      undo.push(() => own.ambulances.update(ambulance.id, { active: false }));
    }
    const account = await createNextUser(users, (n) => `hospital${n}`, { role: 'hospital', hospitalId: hospital.id, passwordHash: request.passwordHash, areaId: id });
    undo.push(() => users.remove(account.id));
    // Last, because from now on the map is built.
    await areaRecords.create({ id, hospitalId: hospital.id, name: details.name, centre: details.position, radiusKm, bbox: boxAround(details.position, radiusKm) });
    return { username: account.username, areaId: id };
  }

  router.post('/:id/approve', adminOnly, async (req, res) => {
    const { id } = req.params;
    const request = await registrations.move(id, 'PENDING', 'APPROVING');
    if (!request) throw gone();
    const undo = [];
    let live = false;
    try {
      if (request.radiusKm) {
        const made = await makeArea(request, undo);
        live = true;
        await registrations.move(id, 'APPROVING', 'APPROVED', { ...made, passwordHash: null });
        onNewArea();
        describe(res, request.hospital.name, { username: made.username });
        res.json({ username: made.username });
        return;
      }
      const now = Date.now();
      const hospital = await hospitals.create({ ...request.hospital, plan: startPlan('trial', now), joinedAt: new Date(now).toISOString() });
      if (!hospital) throw new HttpError(409, 'NAME_TAKEN', `${request.hospital.name} already exists`);
      undo.push(() => hospitals.update(hospital.id, { active: false }));
      const fleet = [];
      for (const { homeNodeId } of request.ambulances) {
        const ambulance = await createNextAmbulance(ambulances, { homeNodeId, hospitalId: hospital.id });
        undo.push(() => ambulances.update(ambulance.id, { active: false }));
        fleet.push(ambulance);
      }
      // The records of a closed hospital or a retired ambulance can be used again. Their old logins must not.
      const old = await users.disableFor({ hospitalId: hospital.id, ambulanceIds: fleet.map(({ id: ambulanceId }) => ambulanceId) });
      old.forEach(sessions.end);
      const account = await createNextUser(users, (n) => `hospital${n}`, {
        role: 'hospital', hospitalId: hospital.id, passwordHash: request.passwordHash,
      });
      undo.push(() => users.remove(account.id));
      runner.change((world) => fleet.reduce(
        (result, ambulance) => addAmbulance(graph, result.world, { id: ambulance.id, code: ambulance.code, nodeId: ambulance.homeNodeId, hospitalId: hospital.id, duty: 'NEW' }),
        addHospital(graph, world, { ...request.hospital, id: hospital.id }),
      ));
      live = true;
      await registrations.move(id, 'APPROVING', 'APPROVED', { username: account.username, passwordHash: null });
      describe(res, request.hospital.name, { username: account.username });
      res.json({ username: account.username });
    } catch (error) {
      if (!live) {
        for (const step of undo.reverse()) await step();
        await registrations.move(id, 'APPROVING', 'PENDING');
      }
      throw error;
    }
  });

  router.post('/:id/reject', adminOnly, async (req, res) => {
    const request = await registrations.move(req.params.id, 'PENDING', 'REJECTED', { passwordHash: null });
    if (!request) throw gone();
    describe(res, request.hospital.name);
    res.status(204).end();
  });
  return router;
}
