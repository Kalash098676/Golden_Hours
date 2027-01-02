// One running area: its road graph, its world, its signals, and everything that is saved about it. The engine is the
// same for all of them. Nothing here knows about another area.

import { randomUUID } from 'node:crypto';
import { ReplacedError } from '../db/errors.js';
import { atRealTime, createWorld } from '../core/engine.js';
import { forgetBooking } from '../core/patientData.js';
import { createPlanner } from '../core/redeploy.js';
import { findNearestNode } from '../core/routing/graph.js';
import { restoreWorld, startingFleet, takeSnapshot } from '../core/restore.js';
import { lightsAhead, tripView, wayToHospital } from '../core/tripView.js';
import { travelTimesNow } from '../core/traffic/travelTimes.js';
import { describeError, logLine } from '../http/requestLog.js';
import { createPhones } from '../sim/phones.js';
import { createPriorityDesk, neededSignals } from '../sim/priorityDesk.js';
import { createRaceRunner } from '../sim/raceRunner.js';
import { createRealClock } from '../sim/realClock.js';
import { createRecorder } from '../sim/recorder.js';
import { createSimRunner } from '../sim/simRunner.js';
import { createTrackers } from '../sim/trackers.js';
import { createSimulatedController } from '../sim/simulatedController.js';
import { eventMessage, publicResult, raceStateMessage, snapshotMessage, stateMessage } from '../ws/messages.js';

/**
 * @param {object} deps.area     its record: id, name, centre, bbox, ...
 * @param {object} deps.graph
 * @param {object} [deps.demand, deps.waitingSpots]  only the built-in area has them. Without them nothing is planned
 * @param {object} deps.repos    the repositories of this area alone, see reposFor() in server.js
 * @param {object} deps.config   realOnly, shadow, ownOnly, simSpeed
 * @param {() => object | null} deps.getHub  from ws/hub.js, once the server listens
 * @param {(error: Error) => void} deps.onCrash  the engine of this area has stopped
 * @param {boolean} [deps.takeOver]  with a standby server, see db/repositories/lease.js
 */
export async function createRuntime({
  area, graph, demand = null, waitingSpots = null, repos, config, getHub, onCrash, mayDecide = () => true, takeOver = false, onReplaced = () => {}, tell = () => {},
}) {
  const { realOnly = false } = config;
  const { ambulances, hospitals, signals, emergencies, liveState } = repos;
  const broadcast = (message) => getHub()?.broadcast(message, area.id);
  const isWatched = () => (getHub()?.count(area.id) ?? 0) > 0;

  const [savedFleet, savedHospitals, signalList] = await Promise.all([ambulances.listActive(), hospitals.listActive(), signals.list()]);
  // If the server stopped while a new map was being saved, a place can name a crossing of the other map.
  const onMap = (key) => (item) => (area.builtIn || graph.nodes.has(item[key]) ? item : { ...item, [key]: findNearestNode(graph, item.position ?? area.centre).node.id });
  const [fleet, hospitalList] = [savedFleet.map(onMap('homeNodeId')), savedHospitals.map(onMap('nodeId'))];
  let world = createWorld(graph, { ambulances: startingFleet(fleet, realOnly), hospitals: hospitalList, signals: signalList });
  if (realOnly) ({ world } = atRealTime({ ...world, ...(config.ownOnly && { ownOnly: true }), ...(config.shadow ? { shadow: true } : { mustAccept: true }) }, Date.now() / 1000));

  // Calls go on after a restart, unless the server now runs another kind of fleet.
  const saved = await liveState.claim();
  if (takeOver) await emergencies.takeOverOpen(); // the server before this one can no longer change them
  // A state that has stopped the area twice would do it again and again, so then it starts new.
  let crashes = saved?.crashes ?? 0;
  // With real ambulances only the snapshot is left out then, and every open call starts again from its own record.
  const isBroken = crashes >= (realOnly ? 4 : 2);
  const onlyCalls = realOnly && crashes >= 2;
  if (onlyCalls && !isBroken) console.error('The saved live state stopped the server twice. Continuing with the saved calls only.');
  if (isBroken) console.error(`The saved live state of ${area.id} stopped it ${crashes} times. Starting without it.`);
  let canGoOn = saved !== null && saved.realOnly === realOnly && !isBroken;
  if (canGoOn) {
    const state = onlyCalls ? { ...saved.state, ambulances: [], hospitals: [], congestion: [], emergencies: [] } : saved.state;
    const stored = await emergencies.listForRestore(state.emergencies.map(({ id }) => id));
    try {
      ({ world } = restoreWorld(graph, world, state, stored));
    } catch (error) {
      canGoOn = false; // a damaged record must not keep the area from starting
      console.error(`Could not continue the saved live state of ${area.id}:`, error);
    }
  }
  if (world.emergencies.length > 0) console.log(`Continued ${world.emergencies.length} open emergencies in ${area.id}.`);
  const interrupted = await emergencies.interruptUnfinished(world.emergencies.map(({ id }) => id));
  if (interrupted > 0) {
    console.warn(`Marked ${interrupted} unfinished emergencies as INTERRUPTED.`);
    tell(`After a restart, ${interrupted} open calls could not go on. See "Ended without confirmation" on the live map.`);
  }

  // Tells apart the emergencies of each run. A continued run keeps its id, because its clock goes on too.
  // The clock is another one if the saved state is from before real ambulances had real time.
  const runId = canGoOn && (saved.state.realTime ?? false) === realOnly ? saved.runId : randomUUID();
  const decisions = repos.decisionsOf(runId);
  const congestionEvents = repos.congestionOf(runId);
  const recorder = createRecorder({ save: async (emergency) => {
    try {
      await emergencies.save(emergency, runId);
    } catch (error) {
      if (error instanceof ReplacedError) onReplaced();
      throw error; // never counts as saved
    }
  } });
  const decisionRecorder = createRecorder({ save: (decision) => decisions.save(decision) });
  const congestionRecorder = createRecorder({ save: (congestion) => congestionEvents.save(congestion) });
  const raceRecorder = createRecorder({ save: (race) => repos.races.save(race) });
  const priorityRecorder = createRecorder({ save: (request) => repos.priorityLog.save(request) });
  const auditRecorder = createRecorder({ save: (entry) => repos.audit.save(entry) });
  let replaced = false;
  const stateRecorder = createRecorder({
    save: async (item) => {
      if (await liveState.save(item) || replaced) return;
      replaced = true;
      console.warn(`Another server has taken over the live state of ${area.id}. Stop this one.`);
    },
  });
  const saveState = () => stateRecorder.record({ id: 'live state', state: takeSnapshot(runner.getWorld()), runId, realOnly, crashes });

  const finishedRace = ({ id, info, race: { results } }) => ({
    id, ...info, status: 'FINISHED', normal: publicResult(results.normal), corridor: publicResult(results.corridor),
    savedSeconds: Math.round((results.normal.totalSeconds - results.corridor.totalSeconds) * 10) / 10,
  });
  const raceRunner = createRaceRunner({
    graph,
    onUpdate: (entry) => getHub()?.sendToRace(entry.id, raceStateMessage(graph, entry)),
    onFinish: (entry) => {
      const race = finishedRace(entry);
      raceRecorder.record(race);
      getHub()?.sendToRace(entry.id, { type: 'race.finished', payload: race });
    },
    onError: (error, { id }) => {
      logLine('error', 'RACE STOPPED', { error: describeError(error) });
      getHub()?.sendToRace(id, { type: 'error', payload: { message: 'The race stopped because of a problem' } });
    },
  });
  /** What someone who joins a race needs first. A race of another area does not exist here. */
  function getRaceMessages(id) {
    const entry = raceRunner.get(id);
    if (!entry) return [{ type: 'error', payload: { message: 'That race is no longer available' } }];
    const state = raceStateMessage(graph, entry);
    return entry.timer ? [state] : [state, { type: 'race.finished', payload: finishedRace(entry) }];
  }

  /** Also tells the staff when calls are not saved, because a restart would then lose them. */
  const getSettings = () => ({ ...runner.getSettings(), savingLate: recorder.isLate(3000) });
  const withTrips = (message) => ({ ...message, payload: { ...message.payload, trips: [...trips.values()].map(({ view }) => view) } });
  const getSnapshot = () => withLights(withTrips(snapshotMessage(graph, runner.getWorld(), getSettings())), runner.getWorld());

  // The whole trip of each ambulance with a call, see core/tripView.js. With real ambulances there are no signals to show.
  const trips = new Map(); // ambulance id -> { key, next, view }
  function updateTrip(ambulanceId) {
    const current = runner.getWorld();
    const ambulance = current.ambulances.find(({ id }) => id === ambulanceId);
    const emergency = ambulance?.emergencyId && current.emergencies.find(({ id }) => id === ambulance.emergencyId);
    if (!emergency) {
      if (trips.delete(ambulanceId)) broadcast({ type: 'trip.updated', payload: { ambulanceId, emergencyId: null } });
      return;
    }
    const old = trips.get(ambulanceId);
    const key = [emergency.id, emergency.status, emergency.nodeId, emergency.hospitalId].join();
    if (old?.key === key && old.route === ambulance.route?.edgeIds) return;
    const next = old?.key === key ? old.next : wayToHospital(graph, current, emergency);
    trips.set(ambulanceId, { key, next, route: ambulance.route?.edgeIds, view: tripView(graph, emergency, ambulance, next) });
    broadcast({ type: 'trip.updated', payload: trips.get(ambulanceId).view });
  }
  /** Adds the light of every signal ahead to each ambulance on a trip. */
  function withLights(message, current) {
    if (realOnly || !current.ambulances.some(({ emergencyId }) => emergencyId)) return message;
    const cost = travelTimesNow(graph, current);
    return { ...message, payload: { ...message.payload, ambulances: message.payload.ambulances.map((item, i) => (
      current.ambulances[i].emergencyId ? { ...item, lights: lightsAhead(graph, current, current.ambulances[i], cost) } : item
    )) } };
  }
  const listeners = []; // told about each changed call
  const runner = createSimRunner({
    graph, world, speed: config.simSpeed, realOnly, mayDecide,
    planner: demand && waitingSpots ? createPlanner(graph, demand, { saved: waitingSpots }) : null,
    onState: (current) => { if (isWatched()) broadcast(withLights(stateMessage(graph, current, getSettings()), current)); },
    clock: realOnly ? createRealClock({ from: world.simTime }) : null,
    onEvents: (raw) => {
      // A booked call is over: nobody gets the place and the phone number any more, also not the database.
      const events = raw.map((event) => (event.type === 'EMERGENCY_UPDATED' ? { ...event, emergency: forgetBooking(event.emergency), track: event.emergency.booking?.track } : event));
      if (events.some(({ type }) => type === 'EMERGENCY_UPDATED')) saveState();
      for (const event of events) {
        if (isWatched()) broadcast(event.type === 'FLEET_CHANGED' ? getSnapshot() : eventMessage(graph, event, runner.getWorld()));
        if (event.type === 'EMERGENCY_UPDATED') {
          recorder.record(event.emergency);
          for (const listener of listeners) listener(event.emergency, event.track);
        }
        if (event.type === 'SIGNAL_DECISION') decisionRecorder.record(event.decision);
      }
      if (!realOnly && raw.some(({ type }) => ['EMERGENCY_UPDATED', 'ROUTE_UPDATED', 'FLEET_CHANGED'].includes(type))) {
        for (const id of new Set([...trips.keys(), ...runner.getWorld().ambulances.filter(({ emergencyId }) => emergencyId).map((item) => item.id)])) updateTrip(id);
      }
    },
    onProblem: (error) => logLine('error', 'CALL STOPPED', { error: describeError(error) }), // the other calls go on
    onError: (error) => {
      logLine('error', 'ENGINE STOPPED', { area: area.id, error: describeError(error) });
      onCrash(error);
    },
  });

  // Only a simulated controller exists. With real ambulances there is none, so nobody can be told that a real light is green.
  const priorityDesk = createPriorityDesk({
    controller: realOnly ? null : createSimulatedController({ getWorld: runner.getWorld, change: runner.change }),
    getNeeded: () => neededSignals(graph, runner.getWorld()),
    onChange: (requests) => broadcast({ type: 'priority.updated', payload: { requests } }),
    onEnd: priorityRecorder.record,
  });
  const phones = createPhones({ onChange: (list) => broadcast({ type: 'phones.updated', payload: { phones: list } }) });

  const trackers = createTrackers({ graph, runner, ambulances, serviceArea: config.serviceArea ?? undefined });
  if (realOnly) trackers.load(fleet);

  let timers = [];
  return {
    id: area.id, area, graph, demand, runner, raceRunner, phones, priorityDesk, trackers, fleet, crewContact: {},
    serviceArea: config.serviceArea ?? undefined, // the box around the map
    ambulances, hospitals, signals, decisions, emergencies, races: repos.races, analytics: repos.analytics, missedCalls: repos.missedCalls,
    audit: { record: (entry) => auditRecorder.record({ id: repos.audit.newId(), at: new Date(), ...entry }), list: repos.audit.list },
    recordCongestion: congestionRecorder.record,
    waitUntilSaved: recorder.waitUntilSaved,
    isSavingLate: (ms = 10_000) => recorder.isLate(ms),
    getSnapshot, getRaceMessages, saveState, getTrip: (ambulanceId) => trips.get(ambulanceId)?.view ?? null,
    onCall: (listener) => listeners.push(listener),
    /** An area with an open call must never be stopped. */
    hasOpenCall: () => runner.getWorld().emergencies.length > 0,
    isBusy: () => runner.getWorld().emergencies.length > 0 || raceRunner.isRunning() || phones.isOpen(),

    start() {
      // Between calls little changes, so then it is saved less often.
      let quietRounds = 0;
      timers = [
        setInterval(() => {
          quietRounds = runner.getWorld().emergencies.length > 0 ? 0 : quietRounds + 1;
          if (quietRounds % 15 === 0) saveState();
        }, 2000),
        setInterval(() => { priorityDesk.check().catch((error) => console.error(`Signal requests failed: ${error.message}`)); }, 1000),
        setInterval(() => { if (mayDecide()) trackers.checkSilent(); }, 5000),
        setTimeout(() => { crashes = 0; }, 60_000), // it runs well
      ];
      if (!realOnly) for (const { id, emergencyId } of runner.getWorld().ambulances) if (emergencyId) updateTrip(id); // after a restart
      runner.start();
    },
    /** Saves everything and stops. @param {boolean} [options.crashed]  counted, so that a broken state is not used for ever */
    async stop({ crashed = false, save = true } = {}) {
      for (const timer of timers) clearInterval(timer);
      runner.stop();
      if (crashed) crashes += 1;
      if (save) saveState();
      else await liveState.release().catch(() => {});
      raceRunner.stopAll();
      phones.removeAll();
      await Promise.all([stateRecorder, recorder, decisionRecorder, congestionRecorder, raceRecorder, priorityRecorder, auditRecorder].map((each) => each.stop()));
    },
  };
}
