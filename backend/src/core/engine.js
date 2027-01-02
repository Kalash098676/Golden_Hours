// The simulation engine. It has no timer, database or network code: it is
// given a world and returns the next one. Same inputs, same outputs.
//
// Ambulance:  AVAILABLE -> TO_PATIENT -> ON_SCENE -> TO_HOSPITAL -> AVAILABLE
// An AVAILABLE ambulance with a route is moving to a better waiting spot. It
// gets no green lights, and a new call can still take it.
// The phone of its driver can move an ambulance instead of the engine, see duty.js.
// Emergency:  WAITING -> TO_PATIENT -> ON_SCENE -> TO_HOSPITAL -> COMPLETED

import { severityEntry } from './condition.js';
import { holdBed, knownFreeBeds, useBed } from './beds.js';
import { chooseAmbulance, chooseHospital, compareUrgency } from './dispatch.js';
import { canDispatch, isLost } from './duty.js';
import { checkOffer, hasDeclined, newOffer } from './offers.js';
import { mayBring, mayServe } from './ownership.js';
import { RuleError } from './errors.js';
import { createIsolation } from './isolate.js';
import { newAmbulance, newHospital, requireIdleAmbulance } from './fleet.js';
import { distanceMeters } from './geo.js';
import { noteSilences } from './silences.js';
import { countSteps, judgeReading, STEP_READINGS } from './gpsQuality.js';
import { followRoute, isAtGoal, isOffMap, LEFT_SCENE_M, routeFromPosition } from './gps.js';
import { advanceAlongRoute, departure, locateOnEdge } from './movement.js';
import { findNearestNode, getNode } from './routing/graph.js';
import { findBetterRoute } from './routing/reroute.js';
import { astar } from './routing/search.js';
import { createSignal, isGreenFor, stepSignal } from './signals/controller.js';
import { carefulSeconds } from './signals/careful.js';
import { junctionOccupiedBy, junctionsAhead, resolveRequests } from './signals/corridor.js';
import { FULL, NONE, priorityFor } from './signals/policy.js';
import { isCleared, queueAt, stepQueues } from './signals/queues.js';
import { indiaClock, TICK_SECONDS, TICKS_PER_SECOND } from './time.js';
import { DEFAULT_CLOCK, edgesInCircle, hourOfDay, moveClock, travelTimesNow } from './traffic/travelTimes.js';

export const DEFAULT_CORRIDOR = { enabled: true, thresholdSeconds: 10 };
export const ON_SCENE_SECONDS = 180; // assumed time to treat and load the patient
const REROUTE_CHECK_TICKS = 5 * TICKS_PER_SECOND;

/**
 * @param {object[]} setup.ambulances  { id, code, nodeId }
 * @param {object[]} setup.hospitals   { id, name, nodeId, specialties, totalBeds, freeBeds }
 * @param {object[]} setup.signals     { junctionId, timings, offset }
 * @param {object} setup.corridor      { enabled, thresholdSeconds, sameForAll? }, see signals/policy.js
 */
export function createWorld(graph, { ambulances, hospitals = [], signals = [], corridor = DEFAULT_CORRIDOR }) {
  const signalSettings = new Map(signals.map((signal) => [signal.junctionId, signal]));
  return {
    tick: 0,
    simTime: 0,
    corridor,
    clock: DEFAULT_CLOCK,
    congestion: [], // areas slowed down by an admin
    fixedTraffic: false, // races keep the traffic of their first moment
    queues: null, // other drivers at the signals; only the cost experiment adds them
    carefulAtRed: false, // true: ambulances pass red lights slowly instead of waiting
    ambulances: ambulances.map((ambulance) => newAmbulance(graph, ambulance)),
    hospitals: hospitals.map((hospital) => newHospital(graph, hospital)),
    signals: graph.junctions.list.map(({ id }) => createSignal(id, signalSettings.get(id))),
    emergencies: [], // unfinished ones only; finished ones live in the database
  };
}

/**
 * With real ambulances the server says what time it is, before every tick and every command.
 * A tick then does not move time itself. There are no signals either: ours are simulated, and nobody may take one for real.
 * @param {number} now  UTC, in seconds since 1970
 */
export function atRealTime(world, now) {
  const next = { ...world, realTime: true, simTime: now, clock: indiaClock(now), corridor: { ...world.corridor, enabled: false } };
  const changed = hourOfDay(next) !== hourOfDay(world) || next.clock.dayType !== world.clock.dayType;
  return { world: next, events: changed ? [trafficEvent(next)] : [] };
}

/**
 * nodeId is the crossing where the route ends. `pin` is the exact place, up to 300 m away from it.
 * @param {object} [details.place]  { address, landmark, floor, access } for the crew, each one optional
 */
function newEmergency(graph, world, { id, type, severity, nodeId, pin = null, place = null, requestKey, createdBy, forHospital, booking }) {
  const node = getNode(graph, nodeId, `Emergency ${id}`);
  return {
    id, type, severity, nodeId,
    position: [node.lat, node.lon],
    ...(pin && { pin, pinMeters: Math.round(distanceMeters(pin, [node.lat, node.lon])) }),
    ...(place && { place }),
    ...(requestKey && { requestKey, createdBy }), // so that a request sent twice is one call
    ...(booking && { booking }), // a patient asked for it on the booking page, see patientData.js
    ...(forHospital && { forHospital }), // its dispatcher took the call, see ownership.js
    status: 'WAITING',
    ambulanceId: null,
    hospitalId: null,
    hospitalName: null,
    times: { created: world.simTime, assigned: null, atPatient: null, leftScene: null, atHospital: null },
    routes: [],
    secondsAtRed: 0,
    reroutes: [],
    severityLog: [], // what the driver confirmed or changed, see condition.js
    foundByDriver: false,
    ...(world.realTime && { realTime: true }), // its times are UTC
  };
}

/**
 * Adds an emergency between ticks. It works while paused too, because it does
 * not move time forward. The next tick sends an ambulance.
 */
export function createEmergency(graph, world, details) {
  const emergency = newEmergency(graph, world, details);
  return {
    world: { ...world, emergencies: [...world.emergencies, emergency] },
    emergency,
    events: [{ type: 'EMERGENCY_UPDATED', emergency }],
  };
}

/**
 * A driver without a job meets a patient. The patient is placed at the next
 * crossing the ambulance reaches, because it can only stop there. With a phone
 * the ambulance is with the patient already.
 */
export function startFoundPatient(graph, world, { id, ambulanceId, type, severity, reason, by, at }) {
  const old = world.ambulances.find((item) => item.id === ambulanceId);
  if (!old) throw new RuleError('Your ambulance is out of service');
  if (old.status !== 'AVAILABLE') throw new RuleError('You already have a job. Tell the dispatcher about this patient.');
  if (!canDispatch(old)) throw new RuleError('Go on duty first');
  const entry = severityEntry({ from: null, to: severity, reason, by, at, simTime: world.simTime });
  const cost = travelTimesNow(graph, world);
  const { nodeId } = departure(graph, old, cost);
  const ambulance = { ...old, emergencyId: id };
  const emergency = {
    ...newEmergency(graph, world, { id, type, severity, nodeId }), ambulanceId, severityLog: [entry], foundByDriver: true,
  };
  recordTime(emergency, 'assigned', world.simTime);
  if (ambulance.mode === 'GPS') {
    Object.assign(ambulance, { status: 'ON_SCENE', route: null, goalId: null, scene: ambulance.position });
    emergency.status = 'ON_SCENE';
    recordTime(emergency, 'atPatient', world.simTime);
  } else {
    startLeg(graph, ambulance, emergency, 'TO_PATIENT', nodeId, cost);
  }
  return {
    world: {
      ...world,
      ambulances: world.ambulances.map((item) => (item === old ? ambulance : item)),
      emergencies: [...world.emergencies, emergency],
    },
    events: [{ type: 'EMERGENCY_UPDATED', emergency }, { type: 'ROUTE_UPDATED', ambulance }],
  };
}

/** Sends a free ambulance to another waiting spot. */
export function repositionAmbulance(graph, world, id, nodeId) {
  requireIdleAmbulance(world, id);
  if (!canDispatch(world.ambulances.find((item) => item.id === id))) throw new RuleError('This ambulance is off duty or has no location');
  getNode(graph, nodeId, 'Waiting spot');
  const ambulance = { ...world.ambulances.find((item) => item.id === id) };
  startRoute(graph, ambulance, nodeId, travelTimesNow(graph, world));
  return {
    world: { ...world, ambulances: world.ambulances.map((item) => (item.id === id ? ambulance : item)) },
    events: [{ type: 'ROUTE_UPDATED', ambulance }],
  };
}

/**
 * The phone reports where the ambulance is. Only this newest position is kept.
 * @param {object} [quality]  how good the reading is, see gpsQuality.js
 * @returns {{ world, events, ignored?: string }}  ignored: why the reading was not used
 */
export function moveByGps(graph, world, id, position, quality = {}) {
  const old = world.ambulances.find((item) => item.id === id);
  if (old?.mode !== 'GPS') throw new RuleError('This ambulance does not use the location of a phone');
  const replace = (changes) => ({ ...world, ambulances: world.ambulances.map((item) => (item === old ? { ...old, ...changes } : item)) });
  const { ignored, repeated, gps } = judgeReading(old.fresh ? old.gps : null, position, quality);
  if (ignored || repeated) return { world: replace({ gps }), events: [], ignored };
  const ambulance = { ...old, position, fresh: true, nodeId: findNearestNode(graph, position).node.id, offMap: isOffMap(graph, position) };
  // After a restart nobody knows any more where the crew stopped.
  if (old.status === 'ON_SCENE') ambulance.scene ??= position;
  const events = [];
  if (old.goalId) {
    ambulance.route = old.route && followRoute(graph, old.route, position);
    if (!ambulance.route && !ambulance.offMap) startRoute(graph, ambulance, old.goalId, travelTimesNow(graph, world));
    if (ambulance.route?.edgeIds !== old.route?.edgeIds) events.push({ type: 'ROUTE_UPDATED', ambulance });
  }
  ambulance.gps = countSteps(gps, {
    isNear: Boolean(ambulance.goalId) && isAtGoal(graph, world, ambulance),
    isAway: old.status === 'ON_SCENE' && distanceMeters(position, ambulance.scene) > LEFT_SCENE_M,
  });
  return { world: replace(ambulance), events };
}

/** Turns the corridor on or off, or changes its threshold. */
export function updateCorridor(world, changes) {
  return { ...world, corridor: { ...world.corridor, ...changes } };
}

/** Changes the simulated time of day or day type, and so the traffic. */
export function updateClock(world, changes) {
  const next = { ...world, clock: moveClock(world, changes) };
  return { world: next, events: [trafficEvent(next)] };
}

/** Slows down every road that touches a circle on the map. */
export function addCongestion(graph, world, { id, position, radiusMeters, multiplier, durationSeconds }) {
  const congestion = {
    id, position, radiusMeters, multiplier,
    edgeIds: edgesInCircle(graph, position, radiusMeters),
    startsAt: world.simTime,
    endsAt: world.simTime + durationSeconds,
  };
  const next = { ...world, congestion: [...world.congestion, congestion] };
  return { world: next, congestion, events: [trafficEvent(next)] };
}

export function removeCongestion(world, id) {
  const next = { ...world, congestion: world.congestion.filter((area) => area.id !== id) };
  return { world: next, events: [trafficEvent(next)] };
}

const trafficEvent = ({ congestion }) => ({ type: 'TRAFFIC_UPDATED', congestion });

/** New timings apply at once, but never skip a yellow or all-red. */
export function updateSignalTimings(world, junctionId, timings) {
  return {
    ...world,
    signals: world.signals.map((signal) => (signal.junctionId === junctionId ? { ...signal, timings } : signal)),
  };
}

/**
 * Advances the world by one tick and reports what happened.
 * @param {boolean} [options.isolate]  a call that fails is set aside instead of stopping everything, see isolate.js
 */
export function tick(graph, world, { isolate = false } = {}) {
  // We change a copy, so the caller's world stays exactly as it was.
  const next = {
    tick: world.tick + 1,
    // Multiplying avoids the tiny errors of adding 0.1 thousands of times.
    simTime: world.realTime ? world.simTime : (world.tick + 1) / TICKS_PER_SECOND,
    ...(world.realTime && { realTime: true }),
    ...(world.ownOnly && { ownOnly: true }),
    ...(world.shadow && { shadow: true }),
    ...(world.mustAccept && { mustAccept: true }), // crews have to say that they take a call, see offers.js
    ...(world.withdrawn && { withdrawn: world.withdrawn }), // cancelled signal requests
    corridor: world.corridor,
    clock: world.clock,
    congestion: world.congestion,
    fixedTraffic: world.fixedTraffic,
    queues: world.queues,
    carefulAtRed: world.carefulAtRed,
    ambulances: world.ambulances.map((ambulance) => ({ ...ambulance })),
    hospitals: world.hospitals.map((hospital) => ({ ...hospital })),
    emergencies: world.emergencies.map((emergency) => ({ ...emergency })),
  };
  const changed = { emergencies: new Set(), ambulances: new Set(), hospitals: new Set(), decisions: [] };
  const failures = [];
  const alone = createIsolation({
    isolate, tick: next.tick,
    onFailure(target, error) {
      failures.push(error);
      if (next.emergencies.includes(target)) changed.emergencies.add(target);
    },
  });

  if (!next.fixedTraffic && next.congestion.some(({ endsAt }) => endsAt <= next.simTime)) {
    next.congestion = next.congestion.filter(({ endsAt }) => endsAt > next.simTime);
  }
  const trafficChanged = next.congestion !== world.congestion || hourOfDay(next) !== hourOfDay(world);
  const cost = travelTimesNow(graph, next);

  if (!next.realTime) releaseBeds(next, changed);
  // Signals first: an ambulance only enters on the light as it is now.
  next.signals = next.realTime ? world.signals : updateSignals(graph, next, world.signals, changed, cost);
  if (next.queues) next.queues = stepQueues(graph, next, next.signals, next.queues);
  if (!next.fixedTraffic && next.tick % REROUTE_CHECK_TICKS === 0) rerouteAmbulances(graph, next, changed, cost, alone);
  for (const ambulance of next.ambulances) {
    const emergency = next.emergencies.find(({ id }) => id === ambulance.emergencyId);
    alone('move', emergency ?? ambulance, [ambulance, ...(emergency ? [emergency] : [])], () => updateAmbulance(graph, next, ambulance, changed, cost));
  }
  if (next.shadow) noteSilences(next, (call) => changed.emergencies.add(call)); // people decide, see shadow.js
  else {
    for (const call of next.emergencies) if (call.offer) alone('offer', call, [call, ...next.ambulances, ...next.hospitals], () => checkOffer(next, call, changed));
    sendAmbulances(graph, next, changed, cost, alone);
    reserveHospitals(graph, next, changed, cost, alone);
  }

  next.emergencies = next.emergencies.filter((emergency) => emergency.status !== 'COMPLETED');
  return {
    world: next,
    failures,
    events: [
      ...[...changed.emergencies].map((emergency) => ({ type: 'EMERGENCY_UPDATED', emergency })),
      ...[...changed.ambulances].map((ambulance) => ({ type: 'ROUTE_UPDATED', ambulance })),
      ...[...changed.hospitals].map((hospital) => ({ type: 'HOSPITAL_UPDATED', hospital })),
      ...changed.decisions.map((decision) => ({ type: 'SIGNAL_DECISION', decision })),
      ...(trafficChanged ? [trafficEvent(next)] : []),
    ],
  };
}

function releaseBeds(world, changed) {
  for (const hospital of world.hospitals) {
    const stillUsed = hospital.bedsFreeAt.filter((time) => time > world.simTime);
    const released = hospital.bedsFreeAt.length - stillUsed.length;
    if (released === 0) continue;
    hospital.bedsFreeAt = stillUsed;
    hospital.freeBeds = Math.min(hospital.totalBeds, hospital.freeBeds + released);
    changed.hospitals.add(hospital);
  }
}

function updateSignals(graph, world, signals, changed, cost) {
  // Where a silent phone is now, nobody knows. It must not block a junction.
  const occupied = new Set(world.ambulances.filter((ambulance) => !isLost(ambulance)).map(({ route }) => junctionOccupiedBy(graph, route)));
  const requests = world.corridor.enabled ? collectRequests(graph, world, cost) : new Map();

  return signals.map((signal) => {
    const isOccupied = occupied.has(signal.junctionId);
    const wanted = requests.get(signal.junctionId);
    // An ambulance without priority never comes first, unless nobody here has any.
    if (!wanted?.some(({ priority }) => priority !== NONE)) return { ...stepSignal(signal, { occupied: isOccupied }), corridorFor: null, conflictKey: null };

    const { winner, loser, reason } = resolveRequests(wanted);
    const conflictKey = loser && `${winner.ambulanceId}>${loser.ambulanceId}`;
    if (loser && conflictKey !== signal.conflictKey) {
      let action = winner.priority === FULL ? 'SWITCH' : 'WAIT_NORMAL_GREEN';
      if (isGreenFor(signal, winner.phase)) action = 'KEEP_GREEN';
      else if (isOccupied) action = 'WAIT_UNTIL_CLEAR';
      changed.decisions.push({
        id: `${world.tick}-${signal.junctionId}`,
        junctionId: signal.junctionId,
        junctionName: graph.junctions.byId.get(signal.junctionId).name,
        simTime: world.simTime,
        winner, loser, reason, action,
      });
    }
    const mayCutShort = winner.priority === FULL;
    const next = stepSignal(signal, { wantedPhase: winner.phase, mayCutShort, occupied: isOccupied });
    return {
      ...next,
      // With limited priority, a red light follows its normal cycle, so it is not held for anyone.
      corridorFor: mayCutShort || isGreenFor(next, winner.phase) ? winner.ambulanceId : null,
      conflictKey,
    };
  });
}

/** Junction id -> the ambulances that need it soon. */
function collectRequests(graph, world, cost) {
  const requests = new Map();
  for (const ambulance of world.ambulances) {
    if (!ambulance.route || !ambulance.emergencyId || isLost(ambulance)) continue; // green lights are only for patients
    const { severity } = world.emergencies.find(({ id }) => id === ambulance.emergencyId);
    for (const ahead of junctionsAhead(graph, ambulance.route, world.corridor.thresholdSeconds, cost)) {
      if (world.withdrawn?.includes(`${ambulance.id} ${ahead.junctionId} ${ambulance.emergencyId}`)) continue; // a dispatcher cancelled this one
      const request = {
        ambulanceId: ambulance.id,
        code: ambulance.code,
        phase: ahead.phase,
        etaSeconds: ahead.etaSeconds,
        severity,
        priority: priorityFor(severity, world.corridor),
        patientOnBoard: ambulance.status === 'TO_HOSPITAL',
      };
      requests.set(ahead.junctionId, [...(requests.get(ahead.junctionId) ?? []), request]);
    }
  }
  return requests;
}

/** Moves ambulances to a clearly faster route, if traffic has created one. */
function rerouteAmbulances(graph, world, changed, cost, alone) {
  for (const ambulance of world.ambulances) {
    if (!ambulance.route || !ambulance.emergencyId) continue;
    const emergency = world.emergencies.find(({ id }) => id === ambulance.emergencyId);
    alone('route', emergency ?? ambulance, [ambulance, ...(emergency ? [emergency] : [])], () => reroute(ambulance, emergency));
  }

  function reroute(ambulance, emergency) {
    const better = findBetterRoute(graph, ambulance.route, cost);
    if (!better) return;
    ambulance.route = better.route;
    const change = { simTime: world.simTime, savedSeconds: Math.round(better.savedSeconds) };
    emergency.reroutes = [...emergency.reroutes, change];
    emergency.routes = [
      ...emergency.routes,
      { ...legRecord(ambulance, { edgeIds: better.route.edgeIds, seconds: better.seconds }), reroute: true },
    ];
    changed.emergencies.add(emergency);
    changed.ambulances.add(ambulance);
  }
}

function updateAmbulance(graph, world, ambulance, changed, cost) {
  const byPhone = ambulance.mode === 'GPS';
  const told = ambulance.told === ambulance.status; // the driver pressed the button for this step, see gps.js
  // When the button was pressed, but never before the step before it.
  const stepTime = ({ times }) => (told ? Math.min(world.simTime, Math.max(ambulance.toldAt ?? world.simTime, ...Object.values(times).filter((time) => time !== null))) : world.simTime);
  const move = () => (byPhone ? told || (!isLost(ambulance) && ambulance.gps?.near >= STEP_READINGS) : drive(graph, world, ambulance, cost));
  if (ambulance.status === 'AVAILABLE') {
    if (!ambulance.goalId && !ambulance.route) return;
    if (!move()) return;
    park(graph, ambulance);
    changed.ambulances.add(ambulance);
    return;
  }
  const emergency = world.emergencies.find(({ id }) => id === ambulance.emergencyId);

  if (ambulance.status === 'ON_SCENE') {
    const ready = byPhone
      ? told || ambulance.gps?.away >= STEP_READINGS
      : world.simTime >= emergency.times.atPatient + ON_SCENE_SECONDS;
    if (!ready || !emergency.hospitalId) return; // stay with the patient until a bed is found
    const leftAt = stepTime(emergency);
    ambulance.told = null;
    const hospital = world.hospitals.find(({ id }) => id === emergency.hospitalId);
    startLeg(graph, ambulance, emergency, 'TO_HOSPITAL', hospital.nodeId, cost);
    recordTime(emergency, 'leftScene', leftAt);
    changed.emergencies.add(emergency);
    changed.ambulances.add(ambulance);
    return;
  }

  if (!move()) {
    if (ambulance.atRed) {
      emergency.secondsAtRed = Math.round((emergency.secondsAtRed + TICK_SECONDS) * 10) / 10;
    }
    return;
  }

  // Arrived: at the patient or at the hospital.
  const arrivedAt = stepTime(emergency);
  ambulance.told = null;
  park(graph, ambulance);
  if (ambulance.status === 'TO_PATIENT') {
    ambulance.status = 'ON_SCENE';
    if (byPhone) ambulance.scene = ambulance.position;
    emergency.status = 'ON_SCENE';
    recordTime(emergency, 'atPatient', arrivedAt);
  } else {
    ambulance.status = 'AVAILABLE';
    ambulance.emergencyId = null;
    if (ambulance.duty === 'NEW') ambulance.mode = null; // its driver was taken off during the trip
    emergency.status = 'COMPLETED';
    recordTime(emergency, 'atHospital', arrivedAt);
    const hospital = world.hospitals.find(({ id }) => id === emergency.hospitalId);
    Object.assign(hospital, useBed(world, hospital));
  }
  changed.emergencies.add(emergency);
  changed.ambulances.add(ambulance);
}

/** Ends a route: the ambulance now stands at its last node. */
function park(graph, ambulance) {
  const edgeIds = ambulance.route?.edgeIds ?? []; // a phone can arrive where the map has no route
  if (edgeIds.length > 0) ambulance.nodeId = graph.edges.get(edgeIds.at(-1)).to;
  ambulance.route = null;
  ambulance.goalId = null;
  startCounting(ambulance);
  ambulance.speedKmh = ambulance.mode === 'GPS' ? null : 0; // a phone sends only its place
  ambulance.atRed = false;
}

/** Moves the ambulance for one tick. Returns true when it reaches the end. */
function drive(graph, world, ambulance, cost) {
  if (!ambulance.route) startRoute(graph, ambulance, ambulance.goalId, cost); // its phone had left the map
  if (ambulance.route.edgeIds.length === 0) return true; // already there
  const mayPass = (edge) => {
    const entry = graph.junctions.entries.get(edge.id);
    if (!entry) return true; // this road does not lead into a signal
    const isGreen = isGreenFor(world.signals.find((s) => s.junctionId === entry.junctionId), entry.phase);
    return world.queues || world.carefulAtRed ? mayLeaveQueue(graph, world, ambulance, edge, isGreen, cost) : isGreen;
  };
  const { route, arrived, stopped } = advanceAlongRoute(graph, ambulance.route, TICK_SECONDS, { cost, mayPass });
  const edge = graph.edges.get(route.edgeIds[route.edgeIndex]);
  const speedKmh = Math.round((edge.length / cost(edge)) * 3.6);
  Object.assign(ambulance, { route, atRed: stopped, speedKmh: stopped ? 0 : speedKmh }, locateOnEdge(edge, route.offset));
  return arrived;
}

/**
 * With other drivers on the road, green is not enough: everyone who stood there
 * first has to leave first. A careful ambulance can go around them instead.
 */
function mayLeaveQueue(graph, world, ambulance, edge, isGreen, cost) {
  const queue = world.queues ? queueAt(graph, world.queues, edge.id) : { arrived: 0, left: 0 };
  if (ambulance.stop?.edgeId !== edge.id) {
    ambulance.stop = { edgeId: edge.id, since: world.simTime, arrivedBefore: queue.arrived, waiting: queue.arrived - queue.left };
  }
  const { since, arrivedBefore, waiting } = ambulance.stop;
  let free = isGreen && isCleared(queue, arrivedBefore);
  if (!free && world.carefulAtRed) {
    const seconds = carefulSeconds(edge, { waiting, isGreen, normalMps: edge.length / cost(edge) });
    free = world.simTime - since >= seconds;
    if (free && !isGreen) {
      const emergency = world.emergencies.find(({ id }) => id === ambulance.emergencyId);
      if (emergency) emergency.redsPassed = (emergency.redsPassed ?? 0) + 1;
    }
  }
  if (free) ambulance.stop = null;
  return free;
}

/** Gives waiting emergencies an ambulance, most urgent first. */
function sendAmbulances(graph, world, changed, cost, alone) {
  const waiting = world.emergencies.filter(({ status }) => status === 'WAITING').sort(compareUrgency);
  for (const emergency of waiting) {
    if (!world.ambulances.some(canDispatch)) return; // all busy: the rest stay in the queue
    // Which ambulance it will be is not known yet, so all are put back if this fails.
    alone('dispatch', emergency, [emergency, ...world.ambulances], () => send(emergency));
  }

  function send(emergency) {
    if (emergency.askPerson) return;
    let allowed = world.ownOnly ? world.ambulances.filter((ambulance) => mayServe(world, ambulance, emergency)) : world.ambulances;
    if (world.ownOnly && !allowed.some(canDispatch)) { // others are free, so a person has to know
      if (!emergency.noOwnAmbulance) changed.emergencies.add(emergency);
      emergency.noOwnAmbulance = true;
      return;
    }
    if (emergency.declined) {
      allowed = allowed.filter((ambulance) => !hasDeclined(emergency, ambulance));
      if (!allowed.some(canDispatch)) { // the free ones have all been asked
        emergency.askPerson = true;
        changed.emergencies.add(emergency);
        return;
      }
    }
    const ambulance = chooseAmbulance(graph, allowed, emergency.nodeId, cost);
    if (!ambulance) {
      // With real ambulances the call is set aside with this problem. The simulation has to go on for the other calls.
      if (world.realTime) throw new Error(`No free ambulance has a route to ${emergency.nodeId}`);
      if (!emergency.noRoute) changed.emergencies.add(emergency);
      emergency.noRoute = true;
      return;
    }
    delete emergency.noRoute;
    delete emergency.noOwnAmbulance;
    ambulance.emergencyId = emergency.id;
    emergency.ambulanceId = ambulance.id;
    if (world.mustAccept) emergency.offer = newOffer(world, ambulance);
    recordTime(emergency, 'assigned', world.simTime);
    startLeg(graph, ambulance, emergency, 'TO_PATIENT', emergency.nodeId, cost);
    changed.emergencies.add(emergency);
    changed.ambulances.add(ambulance);
  }
}

/** Reserves a bed for every patient who has an ambulance but no hospital yet. */
function reserveHospitals(graph, world, changed, cost, alone) {
  const needed = world.emergencies.filter((e) => e.ambulanceId && !e.hospitalId).sort(compareUrgency);
  for (const emergency of needed) alone('hospital', emergency, [emergency], () => reserve(emergency));

  function reserve(emergency) {
    const hospital = pickHospital(graph, world, emergency, cost);
    if (!hospital) return; // none has a bed now, so try again next tick
    holdBed(world, hospital, emergency);
    emergency.hospitalId = hospital.id;
    emergency.hospitalName = hospital.name;
    if (emergency.refusals) emergency.hospitalAnswer = null; // the new one has not answered yet
    changed.emergencies.add(emergency);
    changed.hospitals.add(hospital);
  }
}

/** The nearest suitable one with a free bed, except those that refused this patient. If nobody has confirmed any, the nearest one that could still have a bed. */
export function pickHospital(graph, world, { nodeId, type, ambulanceId, refusals = [] }, cost) {
  const ambulance = world.ambulances.find(({ id }) => id === ambulanceId);
  const open = world.hospitals.filter(({ id }) => mayBring(world, ambulance, id) && !refusals.some(({ hospitalId }) => hospitalId === id));
  const choose = (test) => {
    const list = open.filter((hospital) => test(knownFreeBeds(world, hospital))).map((hospital) => ({ ...hospital, freeBeds: 1 }));
    const chosen = chooseHospital(graph, list, nodeId, type, cost);
    return chosen && world.hospitals.find(({ id }) => id === chosen.id);
  };
  return choose((free) => free > 0) ?? choose((free) => free === null);
}

/** Readings from before a step do not count for it. */
function startCounting(ambulance) {
  if (ambulance.gps) ambulance.gps = { ...ambulance.gps, near: 0, away: 0 };
}

export function startLeg(graph, ambulance, emergency, status, goalId, cost) {
  startCounting(ambulance);
  const path = startRoute(graph, ambulance, goalId, cost);
  ambulance.status = status;
  emergency.status = status;
  emergency.routes = [...emergency.routes, legRecord(ambulance, path)];
}

/** What is saved about a leg. The roads that a real phone took are nobody's business. */
const legRecord = ({ status, mode }, path) => ({ leg: status, ...path, edgeIds: mode === 'GPS' ? [] : path.edgeIds });

/** Gives the ambulance the fastest route from where it is now. A phone outside our map gets none, but keeps its goal. */
export function startRoute(graph, ambulance, goalId, cost) {
  ambulance.goalId = getNode(graph, goalId, 'The goal of a route').id;
  if (ambulance.mode === 'GPS') {
    const found = routeFromPosition(graph, ambulance.position, goalId, cost);
    ambulance.route = found?.route ?? null;
    if (!found) return { edgeIds: [], seconds: null, meters: null };
    return { edgeIds: found.route.edgeIds, seconds: found.seconds, meters: found.meters };
  }
  const start = departure(graph, ambulance, cost);
  const path = astar(graph, start.nodeId, goalId, cost, start.arrivedBy);
  if (!path) throw new RuleError('No road that it may use leads there');
  const edgeIds = [...start.edgeIds, ...path.edgeIds];
  ambulance.route = { edgeIds, edgeIndex: 0, offset: start.offset };
  return { ...path, edgeIds, seconds: start.seconds + path.seconds, meters: start.meters + path.meters };
}

export function recordTime(emergency, name, simTime) {
  emergency.times = { ...emergency.times, [name]: simTime };
}
