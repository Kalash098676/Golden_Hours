import { Router } from 'express';
import { assignmentOptions, CANCEL_REASONS, cancelEmergency, CLOSE_OUTCOMES, closeTrip, reassign } from '../../core/assignment.js';
import { chooseRoute } from '../../core/routing/alternatives.js';
import { describe } from '../audit.js';
import { allow } from '../auth.js';
import { routeOptionsView } from '../cityView.js';
import { HttpError } from '../errors.js';
import { invalidInput, PLACE_FIELDS, requireEmergencyDetails, requireNodeNear, requireObject, requirePlace, requireRoomForEmergency } from '../validate.js';

const STATUSES = ['WAITING', 'TO_PATIENT', 'ON_SCENE', 'TO_HOSPITAL', 'COMPLETED', 'CANCELLED', 'INTERRUPTED'];

const requireId = (id) => {
  if (!/^[0-9a-f]{24}$/.test(id)) throw invalidInput('That is not a valid emergency id');
  return id;
};

export function emergencyRoutes({ graph, runner, emergencies, waitUntilSaved = async () => true }) {
  const router = Router();
  router.use(allow('admin', 'dispatcher'));

  router.post('/', async (req, res) => {
    const body = requireObject(req.body, ['position', 'type', 'severity', ...Object.keys(PLACE_FIELDS)]);
    const { type, severity } = requireEmergencyDetails(body);
    const node = requireNodeNear(graph, body.position, 'position');
    const place = requirePlace(body);
    requireRoomForEmergency(runner.getWorld());
    const emergency = runner.createEmergency({ id: emergencies.newId(), type, severity, nodeId: node.id, pin: body.position, place });
    describe(res, emergency.id, { type, severity });
    // The ambulance is on its way already, because a slow database must not hold up help. The answer says if the call is safe.
    res.status(201).json({ ...emergency, saved: await waitUntilSaved(emergency.id) });
  });

  router.get('/', async (req, res) => {
    const limit = Number(req.query.limit ?? 20);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw invalidInput('limit must be from 1 to 100');
    const { status } = req.query;
    if (status !== undefined && !STATUSES.includes(status)) {
      throw invalidInput(`status must be one of ${STATUSES.join(', ')}`);
    }
    res.json(await emergencies.listRecent({ limit, status }));
  });

  router.get('/:id', async (req, res) => {
    const emergency = await emergencies.findById(requireId(req.params.id));
    if (!emergency) throw new HttpError(404, 'NOT_FOUND', 'No emergency has that id');
    res.json(emergency);
  });

  // Which ambulances could go, and how long each would need.
  router.get('/:id/options', (req, res) => res.json(assignmentOptions(graph, runner.getWorld(), requireId(req.params.id))));

  // `from` is the ambulance the dispatcher saw, so two dispatchers never undo each other without knowing.
  router.post('/:id/assign', (req, res) => {
    const emergencyId = requireId(req.params.id);
    const { from, to } = requireObject(req.body, ['from', 'to']);
    if (from !== null && typeof from !== 'string') throw invalidInput('from must be the id of an ambulance, or null');
    if (typeof to !== 'string') throw invalidInput('to must be the id of an ambulance');
    const codeOf = (id) => runner.getWorld().ambulances.find((item) => item.id === id)?.code ?? 'none';
    describe(res, emergencyId, { from: codeOf(from), to: codeOf(to) });
    runner.change((world) => reassign(graph, world, { emergencyId, from, to, by: req.user.username }));
    res.status(204).end();
  });

  // The ways this ambulance could drive. The shapes are for the map.
  router.get('/:id/routes', (req, res) => res.json(routeOptionsView(graph, runner.getWorld(), requireId(req.params.id))));

  router.post('/:id/route', (req, res) => {
    const emergencyId = requireId(req.params.id);
    const { via } = requireObject(req.body, ['via']);
    if (typeof via !== 'string') throw invalidInput('via must be the id of a road');
    describe(res, emergencyId);
    runner.change((world) => chooseRoute(graph, world, { emergencyId, via, by: req.user.username }));
    res.status(204).end();
  });

  router.post('/:id/cancel', (req, res) => {
    const emergencyId = requireId(req.params.id);
    const { reason } = requireObject(req.body, ['reason']);
    if (!CANCEL_REASONS.includes(reason)) throw invalidInput(`reason must be one of ${CANCEL_REASONS.join(', ')}`);
    describe(res, emergencyId, { reason });
    runner.change((world) => cancelEmergency(graph, world, { emergencyId, reason, by: req.user.username }));
    res.status(204).end();
  });

  // Ends a trip that cannot go on by itself, for example because the phone of its driver is lost.
  router.post('/:id/close', (req, res) => {
    const emergencyId = requireId(req.params.id);
    const { outcome } = requireObject(req.body, ['outcome']);
    if (!CLOSE_OUTCOMES.includes(outcome)) throw invalidInput(`outcome must be one of ${CLOSE_OUTCOMES.join(', ')}`);
    describe(res, emergencyId, { outcome });
    runner.change((world) => closeTrip(world, { emergencyId, outcome, by: req.user.username }));
    res.status(204).end();
  });

  return router;
}
