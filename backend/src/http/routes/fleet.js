// Admin changes to ambulances and hospitals. Each change goes to both the
// database (for the next start) and the live simulation (for right now).

import { Router } from 'express';
import { SPECIALTY_FOR_TYPE } from '../../core/dispatch.js';
import { repositionAmbulance } from '../../core/engine.js';
import {
  addAmbulance, addHospital, moveAmbulance, removeAmbulance, removeHospital, updateHospital,
} from '../../core/fleet.js';
import { allow } from '../auth.js';
import { HttpError } from '../errors.js';
import { invalidInput, requireNodeNear, requireObject, requireWholeNumber } from '../validate.js';

const SPECIALTIES = [...new Set(Object.values(SPECIALTY_FOR_TYPE))];
const BEDS = { min: 0, max: 500 };

function requireSpecialties(value) {
  if (!Array.isArray(value) || value.length === 0 || !value.every((item) => SPECIALTIES.includes(item))) {
    throw invalidInput(`specialties must be a list from ${SPECIALTIES.join(', ')}`);
  }
  return [...new Set(value)];
}

const notFound = (what) => new HttpError(404, 'NOT_FOUND', `No active ${what} has that id`);

export function fleetRoutes({ graph, runner, ambulances, hospitals }) {
  const router = Router();
  const adminOnly = allow('admin');

  function requireLive(list, id, what) {
    const item = runner.getWorld()[list].find((each) => each.id === id);
    if (!item) throw notFound(what);
    return item;
  }

  router.get('/ambulances', allow('admin', 'dispatcher'), async (req, res) => res.json(await ambulances.listActive()));

  router.post('/ambulances', adminOnly, async (req, res) => {
    const { code, position } = requireObject(req.body, ['code', 'position']);
    if (typeof code !== 'string' || !/^AMB-[1-9]\d{0,2}$/.test(code)) throw invalidInput('code must look like AMB-7');
    const node = requireNodeNear(graph, position, 'position');
    const ambulance = await ambulances.create({ code, homeNodeId: node.id });
    if (!ambulance) throw new HttpError(409, 'CODE_TAKEN', `${code} is already in use`);
    runner.change((world) => addAmbulance(graph, world, { id: ambulance.id, code, nodeId: node.id }));
    res.status(201).json(ambulance);
  });

  router.patch('/ambulances/:id', adminOnly, async (req, res) => {
    const { position } = requireObject(req.body, ['position']);
    const node = requireNodeNear(graph, position, 'position');
    const { id } = requireLive('ambulances', req.params.id, 'ambulance');
    runner.change((world) => moveAmbulance(graph, world, id, node.id)); // refuses if it is on a trip
    res.json(await ambulances.update(id, { homeNodeId: node.id }));
  });

  // Unlike PATCH, this makes the ambulance drive there, and its home stays the same.
  router.post('/ambulances/:id/reposition', allow('admin', 'dispatcher'), (req, res) => {
    const { nodeId } = requireObject(req.body, ['nodeId']);
    if (typeof nodeId !== 'string' || !graph.nodes.has(nodeId)) throw invalidInput('nodeId must be a place on the map');
    const { id } = requireLive('ambulances', req.params.id, 'ambulance');
    runner.change((world) => repositionAmbulance(graph, world, id, nodeId));
    res.status(204).end();
  });

  router.delete('/ambulances/:id', adminOnly, async (req, res) => {
    const { id } = requireLive('ambulances', req.params.id, 'ambulance');
    runner.change((world) => removeAmbulance(world, id));
    await ambulances.update(id, { active: false }); // kept, because old trips refer to it
    res.status(204).end();
  });

  // Bed counts change during a run, so take them from the live simulation.
  router.get('/hospitals', allow('admin', 'dispatcher'), async (req, res) => {
    const live = new Map(runner.getWorld().hospitals.map((hospital) => [hospital.id, hospital]));
    const list = await hospitals.listActive();
    res.json(list.map((hospital) => ({ ...hospital, freeBeds: live.get(hospital.id)?.freeBeds ?? hospital.freeBeds })));
  });

  router.post('/hospitals', adminOnly, async (req, res) => {
    const body = requireObject(req.body, ['name', 'position', 'specialties', 'totalBeds']);
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (name.length < 3 || name.length > 60) throw invalidInput('name must have 3 to 60 characters');
    const specialties = requireSpecialties(body.specialties);
    const totalBeds = requireWholeNumber(body.totalBeds, 'totalBeds', { ...BEDS, min: 1 });
    const node = requireNodeNear(graph, body.position, 'position');
    const details = { name, position: body.position, nodeId: node.id, specialties, totalBeds, freeBeds: totalBeds };
    const hospital = await hospitals.create(details);
    if (!hospital) throw new HttpError(409, 'NAME_TAKEN', `${name} already exists`);
    runner.change((world) => addHospital(graph, world, { ...details, id: hospital.id }));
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
    const { id } = requireLive('hospitals', req.params.id, 'hospital');
    runner.change((world) => updateHospital(world, id, changes));
    res.json(await hospitals.update(id, changes));
  });

  router.delete('/hospitals/:id', adminOnly, async (req, res) => {
    const { id } = requireLive('hospitals', req.params.id, 'hospital');
    runner.change((world) => removeHospital(world, id));
    await hospitals.update(id, { active: false });
    res.status(204).end();
  });

  return router;
}
