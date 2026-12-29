// A hospital asks to join with its ambulances. Nothing changes in the
// simulation until an admin approves the request.

import { createHash, randomBytes } from 'node:crypto';
import { Router } from 'express';
import { hashPassword } from '../../auth/passwords.js';
import { addAmbulance, addHospital } from '../../core/fleet.js';
import { allow } from '../auth.js';
import { HttpError } from '../errors.js';
import { createLimiter } from '../rateLimit.js';
import { invalidInput, requireHospitalDetails, requireNodeNear, requireObject } from '../validate.js';

const MAX_AMBULANCES = 5;
const MAX_PENDING = 20;
const MAX_CODE_NUMBER = 999; // AMB-999

// Only the hash is stored, so a stolen database opens nobody's status page.
const hashCode = (code) => createHash('sha256').update(code).digest('hex');
const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();

/** For anyone, without a login. */
export function registrationRoutes({ graph, runner, registrations }) {
  const router = Router();
  const places = graph.junctions.list.map(({ id, name, position }) => ({ id, name, position }));
  // Counted for all visitors together, because it protects the one list that an admin has to read.
  const limiter = createLimiter({ max: 20, windowMs: 3600 * 1000 });

  router.get('/places', (req, res) => res.json(places));

  router.post('/', async (req, res) => {
    const body = requireObject(req.body, ['name', 'position', 'specialties', 'totalBeds', 'ambulances', 'driverPassword']);
    const hospital = requireHospitalDetails(graph, body);
    if (!Array.isArray(body.ambulances) || body.ambulances.length < 1 || body.ambulances.length > MAX_AMBULANCES) {
      throw invalidInput(`Register 1 to ${MAX_AMBULANCES} ambulances`);
    }
    const ambulances = body.ambulances.map((position) => ({ homeNodeId: requireNodeNear(graph, position, 'position').id }));
    const { driverPassword } = body;
    if (typeof driverPassword !== 'string' || driverPassword.length < 8 || driverPassword.length > 200) {
      throw invalidInput('The driver password needs 8 to 200 characters');
    }

    if (limiter.isBlocked('all')) throw new HttpError(429, 'TOO_MANY', 'Too many registrations at the moment. Try again in an hour.');
    limiter.fail('all');
    const pending = await registrations.listPending();
    if (pending.length >= MAX_PENDING) throw new HttpError(429, 'TOO_MANY', 'Too many requests are waiting. Try again later.');
    const names = [...runner.getWorld().hospitals, ...pending.map((item) => item.hospital)].map(({ name }) => name);
    if (names.some((name) => sameName(name, hospital.name))) {
      throw new HttpError(409, 'NAME_TAKEN', `${hospital.name} is already registered or waiting for approval`);
    }

    const code = randomBytes(18).toString('base64url');
    await registrations.create({ hospital, ambulances, passwordHash: await hashPassword(driverPassword), codeHash: hashCode(code) });
    res.status(201).json({ code });
  });

  // The code comes in the body, because addresses end up in logs.
  router.post('/status', async (req, res) => {
    const { code } = requireObject(req.body, ['code']);
    if (typeof code !== 'string' || code.length > 50) throw invalidInput('code must be the text from the link');
    const found = await registrations.findByCodeHash(hashCode(code));
    if (!found) throw new HttpError(404, 'NOT_FOUND', 'No registration belongs to this link');
    const { status, hospital, ambulances, drivers = [] } = found;
    res.json({
      status: status === 'APPROVING' ? 'PENDING' : status, name: hospital.name, ambulanceCount: ambulances.length, drivers,
    });
  });
  return router;
}

/** For admins. */
export function registrationAdminRoutes({ graph, runner, registrations, hospitals, ambulances, users }) {
  const router = Router();
  const adminOnly = allow('admin');
  const gone = () => new HttpError(404, 'NOT_FOUND', 'This request is no longer waiting');

  router.get('/', adminOnly, async (req, res) => res.json(await registrations.listPending()));

  /** Saves an ambulance under the next free code. It gets no calls until its driver has set it up. */
  async function createAmbulance(homeNodeId, hospitalId) {
    const numbers = (await ambulances.listActive()).map(({ code }) => Number(code.replace('AMB-', '')));
    for (let number = Math.max(0, ...numbers) + 1; number <= MAX_CODE_NUMBER; number++) {
      const ambulance = await ambulances.create({ code: `AMB-${number}`, homeNodeId, hospitalId, duty: 'OFF', mode: null });
      if (ambulance) return ambulance;
    }
    throw new HttpError(409, 'NO_CODES', 'No ambulance codes are free');
  }

  router.post('/:id/approve', adminOnly, async (req, res) => {
    const { id } = req.params;
    const request = await registrations.move(id, 'PENDING', 'APPROVING');
    if (!request) throw gone();
    const undo = [];
    let live = false;
    try {
      const hospital = await hospitals.create(request.hospital);
      if (!hospital) throw new HttpError(409, 'NAME_TAKEN', `${request.hospital.name} already exists`);
      undo.push(() => hospitals.update(hospital.id, { active: false }));
      const fleet = [];
      for (const { homeNodeId } of request.ambulances) {
        const ambulance = await createAmbulance(homeNodeId, hospital.id);
        undo.push(() => ambulances.update(ambulance.id, { active: false }));
        fleet.push(ambulance);
      }
      // Replaces the login of an old driver whose ambulance was retired, so it stops working.
      const drivers = fleet.map((ambulance) => ({ code: ambulance.code, username: ambulance.code.replace('AMB-', 'driver') }));
      await users.upsertMany(drivers.map(({ username }, i) => (
        { username, role: 'driver', ambulanceId: fleet[i].id, passwordHash: request.passwordHash }
      )));
      runner.change((world) => fleet.reduce(
        (result, ambulance) => addAmbulance(graph, result.world, { id: ambulance.id, code: ambulance.code, nodeId: ambulance.homeNodeId, duty: 'OFF' }),
        addHospital(graph, world, { ...request.hospital, id: hospital.id }),
      ));
      live = true;
      await registrations.move(id, 'APPROVING', 'APPROVED', { drivers, passwordHash: null });
      res.json({ drivers });
    } catch (error) {
      if (!live) {
        for (const step of undo.reverse()) await step();
        await registrations.move(id, 'APPROVING', 'PENDING');
      }
      throw error;
    }
  });

  router.post('/:id/reject', adminOnly, async (req, res) => {
    if (!(await registrations.move(req.params.id, 'PENDING', 'REJECTED', { passwordHash: null }))) throw gone();
    res.status(204).end();
  });
  return router;
}
