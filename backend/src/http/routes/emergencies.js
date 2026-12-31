import { Router } from 'express';
import { assignmentOptions, CANCEL_REASONS, cancelEmergency, CLOSE_OUTCOMES, CLOSE_REASONS, closeTrip, reassign } from '../../core/assignment.js';
import { isSameRequest, nearbyCalls } from '../../core/duplicates.js';
import { canSeeCall, hideBeds, ownerIn, scopeOf } from '../scope.js';
import { ownAmbulances } from '../hospitalView.js';
import { changeHospital, hospitalOptions } from '../../core/hospitalChoice.js';
import { ambulanceChoices, DISAGREE_REASONS, explainDecision, hideSuggestion, hospitalChoices, MISSED_REASONS, OUTSIDE, recordAmbulance, recordHospital } from '../../core/shadow.js';
import { hidePatient, patientPlaceOf } from '../../core/patientData.js';
import { correctPlace } from '../../core/placeCorrection.js';
import { chooseRoute } from '../../core/routing/alternatives.js';
import { answerOffer } from '../../core/offers.js';
import { describe } from '../audit.js';
import { allow } from '../auth.js';
import { routeOptionsView } from '../cityView.js';
import { HttpError } from '../errors.js';
import { invalidInput, PLACE_FIELDS, requireEmergencyDetails, requireNodeNear, requireObject, requirePlace, requireRoomForEmergency } from '../validate.js';

const STATUSES = ['WAITING', 'TO_PATIENT', 'ON_SCENE', 'TO_HOSPITAL', 'COMPLETED', 'CANCELLED', 'INTERRUPTED'];

const forStaff = (emergency) => hideSuggestion(hidePatient(emergency));
const MISSED_DAYS = 31;

const requireId = (id) => {
  if (!/^[0-9a-f]{24}$/.test(id)) throw invalidInput('That is not a valid emergency id');
  return id;
};

/** Made by the page for each new call and sent again with every retry. */
function requireKey(key, needed) {
  if (key === undefined && !needed) return null;
  if (typeof key !== 'string' || !/^[\w-]{16,100}$/.test(key)) throw invalidInput('requestKey must have 16 to 100 letters, digits or - and _');
  return key;
}

export function emergencyRoutes({ graph, runner, emergencies, audit, missedCalls, realOnly = false, shadow = false, waitUntilSaved = async () => true }) {
  const router = Router();
  // Calls of this server that are closed but perhaps not saved yet.
  const byKey = new Map();
  const KEYS_KEPT = 1000;
  const LOOK_UP_MS = 1500;

  const findLive = (key) => runner.getWorld().emergencies.find(({ requestKey }) => requestKey === key) ?? byKey.get(key);
  async function findSaved(key) {
    try {
      const tooSlow = new Promise((resolve, reject) => { setTimeout(() => reject(new Error('the database is too slow')), LOOK_UP_MS).unref(); });
      return await Promise.race([emergencies.findByRequestKey(key), tooSlow]);
    } catch (error) {
      console.error(`Could not look for an earlier request: ${error.message}`);
      return null; // help must not wait for the database
    }
  }
  router.use(allow('admin', 'dispatcher'));

  router.post('/', async (req, res) => {
    const body = requireObject(req.body, ['position', 'type', 'severity', ...Object.keys(PLACE_FIELDS), 'requestKey', 'evenIfNearby']);
    const { type, severity } = requireEmergencyDetails(body);
    const node = requireNodeNear(graph, body.position, 'position');
    const place = requirePlace(body);
    const requestKey = requireKey(body.requestKey, realOnly);
    if (body.evenIfNearby !== undefined && typeof body.evenIfNearby !== 'boolean') throw invalidInput('evenIfNearby must be true or false');
    const by = req.user.username;
    if (requestKey) {
      // Looked up again after the database has answered, because the same request may have arrived twice at once.
      const earlier = findLive(requestKey) ?? (await findSaved(requestKey)) ?? findLive(requestKey);
      if (earlier) {
        if (!isSameRequest(earlier, { type, severity, position: body.position, by })) {
          throw new HttpError(409, 'KEY_USED', 'This request was already used for another call. Look at the list of calls, then add it again.');
        }
        res.status(200).json({ ...forStaff(earlier), saved: await waitUntilSaved(earlier.id) });
        return;
      }
      const nearby = body.evenIfNearby ? [] : nearbyCalls(runner.getWorld(), body.position, (call) => canSeeCall(req.user, call, runner.getWorld()));
      if (nearby.length > 0) throw new HttpError(409, 'NEARBY_CALL', 'There is already a call near this place. It may be the same patient.', { nearby });
    }
    requireRoomForEmergency(runner.getWorld());
    const emergency = runner.createEmergency({ id: emergencies.newId(), type, severity, nodeId: node.id, pin: body.position, place, requestKey, createdBy: by, forHospital: scopeOf(req.user) });
    if (requestKey) {
      byKey.set(requestKey, emergency);
      if (byKey.size > KEYS_KEPT) byKey.delete(byKey.keys().next().value);
    }
    describe(res, emergency.id, { type, severity });
    // The ambulance is on its way already, because a slow database must not hold up help. The answer says if the call is safe.
    res.status(201).json({ ...forStaff(emergency), saved: await waitUntilSaved(emergency.id) });
  });

  const requireShadow = () => { if (!shadow) throw new HttpError(409, 'NOT_IN_SHADOW_MODE', 'This is only possible in shadow mode'); };

  // A call that people handled without entering it here. Without these, the reports would look too good.
  router.post('/missed', async (req, res) => {
    requireShadow();
    const { reason, at = new Date().toISOString() } = requireObject(req.body, ['reason', 'at']);
    if (!MISSED_REASONS.includes(reason)) throw invalidInput(`reason must be one of ${MISSED_REASONS.join(', ')}`);
    const time = typeof at === 'string' && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(at) ? new Date(at) : new Date(NaN);
    const age = Date.now() - time;
    if (!(age >= -60_000 && age <= MISSED_DAYS * 86_400_000)) throw invalidInput(`at must be a time of the last ${MISSED_DAYS} days`);
    await missedCalls.add({ at: time, reason, by: req.user.username });
    describe(res, null, { reason });
    res.status(204).end();
  });

  // For a dispatcher of one hospital, the call of another one does not exist.
  router.param('id', async (req, res, next, id) => {
    if (!scopeOf(req.user)) return next();
    const world = runner.getWorld();
    const call = world.emergencies.find((item) => item.id === id) ?? await emergencies.findById(requireId(id));
    return next(call && canSeeCall(req.user, call, world) ? undefined : new HttpError(404, 'NOT_FOUND', 'No emergency has that id'));
  });

  router.get('/', async (req, res) => {
    const limit = Number(req.query.limit ?? 20);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw invalidInput('limit must be from 1 to 100');
    const { status } = req.query;
    if (status !== undefined && !STATUSES.includes(status)) {
      throw invalidInput(`status must be one of ${STATUSES.join(', ')}`);
    }
    const hospitalId = scopeOf(req.user);
    const scope = hospitalId && { hospitalId, ambulanceIds: ownAmbulances(runner.getWorld(), hospitalId).map(({ id }) => id) };
    res.json((await emergencies.listRecent({ limit, status, ...(scope && { scope }) })).map(forStaff));
  });

  router.get('/:id', async (req, res) => {
    const emergency = await emergencies.findById(requireId(req.params.id));
    if (!emergency) throw new HttpError(404, 'NOT_FOUND', 'No emergency has that id');
    res.json(forStaff(emergency));
  });

  // The exact place of a patient. Every look is written down with the name of the login.
  router.get('/:id/patient', async (req, res) => {
    const id = requireId(req.params.id);
    const emergency = runner.getWorld().emergencies.find((item) => item.id === id) ?? await emergencies.findById(id);
    if (!emergency) throw new HttpError(404, 'NOT_FOUND', 'No emergency has that id');
    audit.record({ by: req.user.username, role: req.user.role, action: 'patient.view', target: id, details: null });
    res.json(patientPlaceOf(emergency));
  });

  // Before the time is over, for example because the patient asks for it.
  router.delete('/:id/patient', allow('admin'), async (req, res) => {
    const id = requireId(req.params.id);
    if (runner.getWorld().emergencies.some((item) => item.id === id)) throw new HttpError(409, 'STILL_OPEN', 'The crew still needs the place. Close the call first.');
    if (!(await waitUntilSaved(id))) throw new HttpError(503, 'NOT_SAVED_YET', 'This call is not saved yet. Try again in a minute.');
    if (!(await emergencies.erasePatient(id))) throw new HttpError(404, 'NOT_FOUND', 'No closed call of a real patient has that id');
    for (const [key, call] of byKey) if (call.id === id) byKey.delete(key);
    describe(res, id);
    res.status(204).end();
  });

  // Which ambulances could go, and how long each would need.
  router.get('/:id/options', (req, res) => {
    const mayTake = (ambulanceId) => !scopeOf(req.user) || ownerIn(runner.getWorld())(ambulanceId) === scopeOf(req.user);
    if (shadow) {
      res.json(ambulanceChoices(runner.getWorld()).filter(({ ambulanceId }) => mayTake(ambulanceId)));
      return;
    }
    res.json(assignmentOptions(graph, runner.getWorld(), requireId(req.params.id)).filter(({ ambulanceId }) => mayTake(ambulanceId)));
  });

  // `from` is the ambulance the dispatcher saw, so two dispatchers never undo each other without knowing.
  router.post('/:id/assign', (req, res) => {
    const emergencyId = requireId(req.params.id);
    const { from, to, late } = requireObject(req.body, ['from', 'to', 'late']);
    if (late !== undefined && typeof late !== 'boolean') throw invalidInput('late must be true or false');
    if (late !== undefined || to === OUTSIDE) requireShadow();
    if (from !== null && typeof from !== 'string') throw invalidInput('from must be the id of an ambulance, or null');
    if (typeof to !== 'string') throw invalidInput('to must be the id of an ambulance');
    const own = scopeOf(req.user);
    if (own && to !== OUTSIDE && ownerIn(runner.getWorld())(to) !== own) throw new HttpError(409, 'NOT_POSSIBLE_NOW', 'You can send only ambulances of your hospital');
    const codeOf = (id) => runner.getWorld().ambulances.find((item) => item.id === id)?.code ?? (id === OUTSIDE ? 'another vehicle' : 'none');
    describe(res, emergencyId, { from: codeOf(from), to: codeOf(to) });
    runner.change((world) => (shadow ? recordAmbulance : reassign)(graph, world, { emergencyId, from, to, by: req.user.username, ...(shadow && { late }) }));
    res.status(204).end();
  });

  // The place was wrong. The ambulance that is on its way gets a new route.
  router.post('/:id/place', (req, res) => {
    const emergencyId = requireId(req.params.id);
    const body = requireObject(req.body, ['position', ...Object.keys(PLACE_FIELDS)]);
    const node = requireNodeNear(graph, body.position, 'position');
    const place = requirePlace(body);
    describe(res, emergencyId);
    runner.change((world) => correctPlace(graph, world, { emergencyId, pin: body.position, nodeId: node.id, place, by: req.user.username }));
    res.status(204).end();
  });

  // The crew said yes on the phone or by radio, so the dispatcher enters it for them.
  router.post('/:id/accepted', (req, res) => {
    const emergencyId = requireId(req.params.id);
    const { ambulanceId } = requireObject(req.body, ['ambulanceId']);
    if (typeof ambulanceId !== 'string') throw invalidInput('ambulanceId must be the id of an ambulance');
    describe(res, emergencyId);
    runner.change((world) => answerOffer(world, { emergencyId, ambulanceId, accept: true, by: req.user.username }));
    res.status(204).end();
  });

  // Why people decided differently from the suggestion.
  router.post('/:id/reason', (req, res) => {
    requireShadow();
    const emergencyId = requireId(req.params.id);
    const { part, reason } = requireObject(req.body, ['part', 'reason']);
    if (typeof part !== 'string' || !Object.hasOwn(DISAGREE_REASONS, part)) throw invalidInput('part must be ambulance or hospital');
    if (!DISAGREE_REASONS[part].includes(reason)) throw invalidInput(`reason must be one of ${DISAGREE_REASONS[part].join(', ')}`);
    describe(res, emergencyId, { part, reason });
    runner.change((world) => explainDecision(world, { emergencyId, part, reason }));
    res.status(204).end();
  });

  router.get('/:id/hospitals', (req, res) => res.json(shadow ? hospitalChoices(runner.getWorld()) : hideBeds(req.user, hospitalOptions(graph, runner.getWorld(), requireId(req.params.id)), ({ hospitalId }) => hospitalId)));

  router.post('/:id/hospital', (req, res) => {
    const emergencyId = requireId(req.params.id);
    const { from, to } = requireObject(req.body, ['from', 'to']);
    if (from !== null && typeof from !== 'string') throw invalidInput('from must be the id of a hospital, or null');
    if (typeof to !== 'string') throw invalidInput('to must be the id of a hospital');
    const nameOf = (id) => runner.getWorld().hospitals.find((item) => item.id === id)?.name ?? 'none';
    describe(res, emergencyId, { from: nameOf(from), to: nameOf(to) });
    runner.change((world) => (shadow ? recordHospital : changeHospital)(graph, world, { emergencyId, from, to, by: req.user.username }));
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
    const { outcome, reason } = requireObject(req.body, ['outcome', 'reason']);
    if (!CLOSE_OUTCOMES.includes(outcome)) throw invalidInput(`outcome must be one of ${CLOSE_OUTCOMES.join(', ')}`);
    if (reason !== undefined && !CLOSE_REASONS.includes(reason)) throw invalidInput(`reason must be one of ${CLOSE_REASONS.join(', ')}`);
    describe(res, emergencyId, { outcome, ...(reason && { reason }) });
    runner.change((world) => closeTrip(world, { emergencyId, outcome, reason, by: req.user.username }));
    res.status(204).end();
  });

  return router;
}
