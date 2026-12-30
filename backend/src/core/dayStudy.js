// Whole days with many emergencies, so that ambulances are busy, queues can
// form and every decision has consequences for the next patient. The same plan
// of a day is given to every way of running the ambulances.

import { SPECIALTY_FOR_TYPE } from './dispatch.js';
import { canDispatch } from './duty.js';
import { addCongestion, createEmergency, createWorld, DEFAULT_CORRIDOR, repositionAmbulance, tick } from './engine.js';
import { average, quantile, round } from './experiment.js';
import { blockOf } from './demand.js';
import { waitingSpot } from './placement.js';
import { assign, planMoves } from './redeploy.js';
import { createRng } from './rng.js';
import { secondsFrom } from './routing/search.js';
import { comparePairs } from './statistics.js';
import { hourOfDay, travelTimesNow } from './traffic/travelTimes.js';

const HOUR = 3600;
export const DAY_SECONDS = 24 * HOUR;

/** Everything here is assumed. There are no real call records. */
export const CALLS_PER_DAY = 120;
/** How busy each hour is compared with the others: quiet nights, busy mornings and evenings. */
export const HOUR_WEIGHTS = [2, 2, 1, 1, 1, 2, 3, 5, 7, 7, 6, 6, 6, 5, 5, 5, 6, 7, 8, 8, 7, 5, 4, 3];
export const SEVERITY_SHARES = [0.2, 0.4, 0.4]; // critical, serious, normal
export const JAMS_PER_DAY = 6;
export const SURGE = { fromHour: 17, hours: 2, factor: 4 };
export const HEAVY = { multiplier: 1.5, jams: 18 };
export const OUTAGE = { ambulances: 2, fromHour: 8, hours: 12 };

export const CONDITIONS = ['normal', 'surge', 'heavyTraffic', 'fewerAmbulances'];

/** A call that nobody reached in this time counts as not served, even if help came later. */
export const UNSERVED_SECONDS = 1800;
export const TARGETS = [240, 480];
const COVERAGE_EVERY = 900;
const AMBULANCES = 6;
const WIND_DOWN = 3 * HOUR; // no new calls, but the last trips may end

/**
 * The calls, jams and missing ambulances of one day. The same seed and condition always give the same day.
 * @param {string[]} [places]  where calls can come from
 * @param {object[]} [calls]   the calls themselves, if they are already known: { at, nodeId, type, severity }
 */
export function planDay(graph, { seed, condition, ambulances, places = [...graph.nodes.keys()], calls: known, dayType = 'weekday' }) {
  if (!CONDITIONS.includes(condition)) throw new Error(`Unknown condition ${condition}`);
  // Separate dice, so that a condition changes only what it is about.
  const [calls, extra, traffic, outage] = [1, 2, 3, 4].map((part) => createRng(seed * 10 + part));
  const types = Object.keys(SPECIALTY_FOR_TYPE);
  const perWeight = CALLS_PER_DAY / HOUR_WEIGHTS.reduce((sum, weight) => sum + weight, 0);

  const callsIn = (rng, hour, expected) => Array.from({ length: poisson(rng, expected) }, () => ({
    at: Math.floor((hour + rng.next()) * HOUR),
    nodeId: rng.pick(places),
    type: rng.pick(types),
    severity: pickSeverity(rng.next()),
  }));
  const planned = known ?? HOUR_WEIGHTS.flatMap((weight, hour) => {
    const usual = callsIn(calls, hour, weight * perWeight);
    const inSurge = condition === 'surge' && hour >= SURGE.fromHour && hour < SURGE.fromHour + SURGE.hours;
    return inSurge ? [...usual, ...callsIn(extra, hour, weight * perWeight * (SURGE.factor - 1))] : usual;
  });

  const jam = () => ({
    at: traffic.int(6 * HOUR, 21 * HOUR),
    position: (({ lat, lon }) => [lat, lon])(graph.nodes.get(traffic.pick([...graph.nodes.keys()]))),
    radiusMeters: traffic.int(150, 400),
    multiplier: traffic.int(2, 4),
    durationSeconds: traffic.int(20, 90) * 60,
  });
  const jams = Array.from({ length: condition === 'heavyTraffic' ? HEAVY.jams : JAMS_PER_DAY }, jam);

  const missing = [];
  while (condition === 'fewerAmbulances' && missing.length < OUTAGE.ambulances) {
    const index = outage.int(0, ambulances - 1);
    if (!missing.includes(index)) missing.push(index);
  }
  return {
    seed, condition, dayType, missing, endsAt: DAY_SECONDS,
    calls: planned.sort((a, b) => a.at - b.at).map((call, i) => ({ ...call, id: `call${String(i).padStart(4, '0')}` })),
    jams: jams.sort((a, b) => a.at - b.at),
    slowdown: condition === 'heavyTraffic' ? HEAVY.multiplier : 1,
  };
}

const pickSeverity = (share) => (share < SEVERITY_SHARES[0] ? 1 : share < SEVERITY_SHARES[0] + SEVERITY_SHARES[1] ? 2 : 3);

/** A random count with this average, like calls that arrive independently of each other. */
export function poisson(rng, expected) {
  const limit = Math.exp(-expected);
  let count = -1;
  for (let product = 1; product > limit; count++) product *= rng.next();
  return count;
}

/**
 * Runs one planned day on the real engine.
 * @param {object} method  { spots: string[], corridor: boolean }
 *   Every ambulance drives back to its own spot after a trip, in every method.
 *   With { planner } instead, redeploy.js decides after every change where free ambulances wait:
 *   { spots, planner, dynamic: false } only at the start of each part of the day, or
 *   { spots, planner, dynamic: true } also whenever an ambulance becomes busy or free.
 */
export function runDay(graph, { ambulances, hospitals, signals }, plan, { spots, corridor, planner = null, dynamic = false, rule }) {
  let world = createWorld(graph, {
    ambulances: ambulances.map((ambulance, i) => ({ ...ambulance, nodeId: spots[i] })),
    hospitals, signals,
    corridor: { ...DEFAULT_CORRIDOR, enabled: corridor },
  });
  world = { ...world, clock: { dayType: plan.dayType ?? 'weekday', startSeconds: 0 } };
  const home = new Map(world.ambulances.map(({ id }, i) => [id, spots[i]]));
  let situation = '';
  let moves = 0;
  let movedSeconds = 0;
  const missingIds = new Set(plan.missing.map((i) => ambulances[i].id));
  if (plan.slowdown > 1) world = slowEverything(graph, world, plan.slowdown);

  const times = new Map(); // call id -> its newest times
  const coverage = [];
  let nextCall = 0;
  let nextJam = 0;
  while (world.simTime < plan.endsAt || (world.emergencies.length > 0 && world.simTime < plan.endsAt + WIND_DOWN)) {
    for (; plan.calls[nextCall]?.at <= world.simTime; nextCall++) {
      const { id, type, severity, nodeId } = plan.calls[nextCall];
      const created = createEmergency(graph, world, { id, type, severity, nodeId });
      world = created.world;
      times.set(id, created.emergency.times);
    }
    for (; plan.jams[nextJam]?.at <= world.simTime; nextJam++) {
      world = addCongestion(graph, world, { id: `jam${nextJam}`, ...plan.jams[nextJam] }).world;
    }
    if (world.tick % 10 === 0) {
      world = changeDuty(world, missingIds);
      if (planner) situation = updateHomes(graph, world, home, { planner, dynamic, rule, situation });
      world = driveHome(graph, world, home, () => { moves += 1; });
      movedSeconds += world.ambulances.filter(({ status, route }) => status === 'AVAILABLE' && route).length;
    }
    if (world.simTime % COVERAGE_EVERY === 0 && world.simTime < plan.endsAt) coverage.push(coveredShare(graph, world));
    const result = tick(graph, world);
    world = result.world;
    for (const { type, emergency } of result.events) if (type === 'EMERGENCY_UPDATED') times.set(emergency.id, emergency.times);
  }
  return { ...summariseDay(plan, times, coverage, ambulances.length), moves, movedSeconds };
}

/** Ambulances leave and rejoin the service when they have no patient. */
function changeDuty(world, missingIds) {
  const from = OUTAGE.fromHour * HOUR;
  const isOut = ({ id }) => missingIds.has(id) && world.simTime >= from && world.simTime < from + OUTAGE.hours * HOUR;
  const wanted = (ambulance) => (isOut(ambulance) ? 'OFF' : 'SIMULATED');
  if (world.ambulances.every((ambulance) => ambulance.status !== 'AVAILABLE' || ambulance.duty === wanted(ambulance))) return world;
  return {
    ...world,
    ambulances: world.ambulances.map((ambulance) => (ambulance.status === 'AVAILABLE' ? { ...ambulance, duty: wanted(ambulance) } : ambulance)),
  };
}

/** Asks the planner again when something changed. Returns what the situation is now. */
function updateHomes(graph, world, home, { planner, dynamic, rule, situation }) {
  const block = blockOf(hourOfDay(world));
  const free = world.ambulances.filter(canDispatch);
  if (!dynamic) {
    // Everyone gets a spot at the start of each part of the day, also those who are busy now.
    if (situation === `${block}`) return situation;
    const spots = planner.spots(world.clock.dayType, block, world.ambulances.length);
    const cost = travelTimesNow(graph, world);
    const seconds = world.ambulances.map(({ id }) => {
      const from = secondsFrom(graph, home.get(id), cost);
      return spots.map((spot) => from.get(spot) ?? HOUR);
    });
    const { spots: chosen } = assign(seconds);
    world.ambulances.forEach(({ id }, i) => home.set(id, spots[chosen[i]]));
    return `${block}`;
  }
  const now = `${block} ${free.map(({ id }) => id)}`;
  if (now === situation) return situation;
  // Without a reason to move, an ambulance waits where it is.
  for (const ambulance of free) home.set(ambulance.id, waitingSpot(graph, ambulance));
  for (const { ambulanceId, nodeId } of planMoves(graph, world, planner, rule)) home.set(ambulanceId, nodeId);
  return now;
}

function driveHome(graph, world, home, onMove) {
  let next = world;
  for (const ambulance of world.ambulances.filter(canDispatch)) {
    const goal = home.get(ambulance.id);
    if (waitingSpot(graph, ambulance) === goal) continue;
    next = repositionAmbulance(graph, next, ambulance.id, goal).world;
    onMove();
  }
  return next;
}

/** Heavy traffic everywhere, as one more congestion area that never ends. */
const slowEverything = (graph, world, multiplier) => ({
  ...world,
  congestion: [{ id: 'all', position: [0, 0], radiusMeters: 0, multiplier, edgeIds: [...graph.edges.keys()], startsAt: 0, endsAt: Infinity }],
});

/** The share of all crossings that a free ambulance reaches within the first target, at this moment. */
function coveredShare(graph, world) {
  const cost = travelTimesNow(graph, world);
  const covered = new Set();
  for (const ambulance of world.ambulances.filter(canDispatch)) {
    const seconds = secondsFrom(graph, ambulance.nodeId, cost);
    for (const [id, value] of seconds) if (value <= TARGETS[0]) covered.add(id);
  }
  return covered.size / graph.nodes.size;
}

function summariseDay(plan, times, coverage, count) {
  const calls = plan.calls.map(({ id, severity }) => {
    const { created, assigned, atPatient, atHospital } = times.get(id);
    const since = (time) => (time === null ? null : Math.round((time - created) * 10) / 10);
    return { severity, wait: since(assigned), response: since(atPatient), total: since(atHospital) };
  });
  const busy = [...times.values()].reduce((sum, { assigned, atHospital }) => (
    assigned === null ? sum : sum + Math.min(atHospital ?? plan.endsAt, plan.endsAt) - Math.min(assigned, plan.endsAt)
  ), 0);
  const inService = count * plan.endsAt - plan.missing.length * OUTAGE.hours * HOUR;
  return { calls, utilization: busy / inService, coverage: coverage.reduce((sum, share) => sum + share, 0) / coverage.length };
}

/** What a group of days looks like together. Every patient counts once. */
export function describeDays(days) {
  const calls = days.flatMap((day) => day.calls);
  // Nobody is left out: a patient whom no ambulance reached counts with the longest possible time.
  const responses = calls.map(reachedAfter).sort((a, b) => a - b);
  const critical = calls.filter(({ severity }) => severity === 1).map(reachedAfter);
  const share = (isWanted) => round(100 * responses.filter(isWanted).length / responses.length);
  return {
    calls: calls.length,
    meanResponse: round(average(responses)),
    medianResponse: round(quantile(responses, 0.5)),
    p90Response: round(quantile(responses, 0.9)),
    criticalResponse: round(average(critical)),
    withinTarget: TARGETS.map((target) => share((seconds) => seconds <= target)),
    unserved: responses.filter((seconds) => seconds > UNSERVED_SECONDS).length,
    waitedForAmbulance: calls.filter(({ wait }) => wait === null || wait >= 1).length,
    utilization: round(100 * average(days.map(({ utilization }) => utilization))),
    coverage: round(100 * average(days.map(({ coverage }) => coverage))),
    movesPerDay: round(average(days.map(({ moves = 0 }) => moves))),
    movingMinutesPerAmbulance: round(average(days.map(({ movedSeconds = 0 }) => movedSeconds)) / 60 / AMBULANCES),
  };
}

const reachedAfter = ({ response }) => response ?? WIND_DOWN;

/** One number per day, because the patients of one day are not independent of each other. */
export const DAY_MEASURES = {
  meanResponse: ({ calls }) => average(calls.map(reachedAfter)),
  p90Response: ({ calls }) => quantile(calls.map(reachedAfter).sort((a, b) => a - b), 0.9),
  withinTarget: ({ calls }) => (100 * calls.filter((call) => reachedAfter(call) <= TARGETS[0]).length) / calls.length,
};

/** Positive always means that "after" is better. The days must be in the same order. */
export function compareDays(before, after) {
  return Object.fromEntries(Object.entries(DAY_MEASURES).map(([name, measure]) => {
    const sign = name === 'withinTarget' ? -1 : 1;
    return [name, comparePairs(before.map((day, i) => sign * (measure(day) - measure(after[i]))))];
  }));
}
