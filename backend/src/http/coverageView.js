// What the coverage map shows. Pure like cityView.js, so the server and the
// public demo share it.

import { BLOCK_HOURS, blockOf, createDemand, hoursOf } from '../core/demand.js';
import { canDispatch } from '../core/duty.js';
import {
  averageDrive, chooseSpots, COVERAGE_LIMITS, coverageShares, demandAt, driveTimes, suggestMove, waitingSpot,
} from '../core/placement.js';
import { mainRoadNodes } from '../core/routing/graph.js';
import { secondsFromClosest } from '../core/routing/search.js';
import { hourOfDay, travelTimesNow } from '../core/traffic/travelTimes.js';

const EVERY = 20; // one possible patient per 20 road nodes keeps this fast

/** Possible patients, weighted by the calls we expect in this part of the day. Without a prediction, all places are equal. */
function patientsFor(graph, demand, clock) {
  if (!demand) return demandAt(graph, { clock, every: EVERY });
  const hours = hoursOf(blockOf(clock.startSeconds / 3600));
  return demand.patients({ dayType: clock.dayType, hours, every: EVERY }).map((patient) => ({ ...patient, clock }));
}

/**
 * Returns a function: world -> coverage now, coverage with planned spots for
 * the same number of ambulances, and a suggested move. The drive times are
 * remembered until the hour, the day type or the congestion changes.
 */
export function createCoverage(graph, roads, demandData) {
  const candidates = mainRoadNodes(graph);
  const demand = demandData && createDemand(graph, demandData);
  let remembered = {};

  function prepare(world) {
    const { dayType } = world.clock;
    const key = `${hourOfDay(world)} ${dayType} ${world.congestion.map(({ id }) => id)}`;
    if (remembered.key !== key) {
      const clock = { dayType, startSeconds: hourOfDay(world) * 3600 };
      remembered = { key, planned: new Map(), rows: driveTimes(graph, patientsFor(graph, demand, clock), world.congestion) };
    }
    return remembered;
  }

  return function coverage(world) {
    const { rows, planned } = prepare(world);
    const spots = world.ambulances.filter(canDispatch).map((a) => waitingSpot(graph, a));
    if (spots.length === 0) return { free: 0, now: null, planned: null, suggestion: null };
    if (!planned.has(spots.length)) planned.set(spots.length, chooseSpots(rows, candidates, spots.length).spots);

    const cost = travelTimesNow(graph, world);
    const view = (nodeIds) => ({
      bands: bandsOf(roads, secondsFromClosest(graph, nodeIds, cost)),
      averageSeconds: Math.round(averageDrive(rows, nodeIds)),
      shares: coverageShares(rows, nodeIds),
    });
    const suggestion = suggestMove(graph, world.ambulances, rows, candidates);
    return {
      free: spots.length,
      now: { ...view(spots), spots: [] }, // the ambulances themselves are on the map
      planned: { ...view(planned.get(spots.length)), spots: planned.get(spots.length).map((id) => positionOf(graph, id)) },
      suggestion: suggestion && { ...suggestion, road: roadName(graph, suggestion.nodeId), position: positionOf(graph, suggestion.nodeId) },
    };
  };
}

/** For each road: 0, 1 or 2, by the drive to its closer end. */
function bandsOf(roads, seconds) {
  return roads.map(({ edges }) => {
    const reached = Math.min(...edges.flatMap(({ from, to }) => [from, to]).map((id) => seconds.get(id) ?? Infinity));
    return COVERAGE_LIMITS.filter((limit) => reached >= limit).length;
  });
}

function positionOf(graph, nodeId) {
  const { lat, lon } = graph.nodes.get(nodeId);
  return [lat, lon];
}

const roadName = (graph, nodeId) => graph.outgoing.get(nodeId).find(({ name }) => name)?.name ?? 'a main road';

/** Returns a function: world -> where calls are expected in this part of the day, the busiest area first. */
export function createExpectedCalls(graph, demandData) {
  const demand = createDemand(graph, demandData);
  return (world) => {
    const block = blockOf(hourOfDay(world));
    const areas = demand.expected({ dayType: world.clock.dayType, hours: hoursOf(block) }).toSorted((a, b) => b.callsPerHour - a.callsPerHour);
    return {
      from: block * BLOCK_HOURS,
      to: (block + 1) * BLOCK_HOURS,
      radiusMeters: demandData.zoneMeters / 2,
      callsPerHour: areas.reduce((sum, { callsPerHour }) => sum + callsPerHour, 0),
      areas,
    };
  };
}
