// Where the next calls are expected, from the saved prediction of ml/train_demand.py.
// It was learned from simulated calls. There are no real call records.

import { secondsTo } from './routing/search.js';
import { travelTimesNow } from './traffic/travelTimes.js';

/** The day is planned in parts, because ambulances cannot move every hour. */
export const BLOCK_HOURS = 4;
export const blockOf = (hour) => Math.floor(hour / BLOCK_HOURS);

/** @param {object} demand  data/demand.json */
export function createDemand(graph, demand) {
  const known = new Set(demand.zones.flatMap(({ nodeIds }) => nodeIds));
  const missing = [...graph.nodes.keys()].find((id) => !known.has(id));
  if (missing) throw new Error(`demand.json does not know place ${missing}. Run ml/train_demand.py again.`);
  return {
    zones: demand.zones,
    /** Expected calls per hour in the whole city. */
    callsPerHour: ({ dayType, hours }) => demand.zones.reduce((sum, zone) => sum + average(zone, dayType, hours), 0),
    /** Expected calls per hour in each area. */
    expected: ({ dayType, hours }) => demand.zones.map((zone) => ({ position: zone.position, callsPerHour: average(zone, dayType, hours) })),
    /** Possible patients: some places of every zone, which share the expected calls of the zone. */
    patients: ({ dayType, hours, every = 12 }) => demand.zones.flatMap((zone) => {
      const places = zone.nodeIds.filter((_, i) => i % every === 0);
      return places.map((nodeId) => ({
        nodeId, weight: average(zone, dayType, hours) / places.length, places: zone.nodeIds.length / places.length,
      }));
    }),
  };
}

const average = (zone, dayType, hours) => hours.reduce((sum, hour) => sum + zone[dayType][hour], 0) / hours.length;
export const hoursOf = (block) => Array.from({ length: BLOCK_HOURS }, (_, i) => block * BLOCK_HOURS + i);

/**
 * The drive from every possible spot to every possible patient.
 * @returns {{ candidates: string[], indexOf: Map<string, number>, table: Float64Array[], weights: number[], places: number[] }}
 */
export function driveTable(graph, patients, candidates, { dayType, hour, congestion = [] }) {
  const cost = travelTimesNow(graph, { clock: { dayType, startSeconds: hour * 3600 }, simTime: 0, congestion });
  const seconds = patients.map(({ nodeId }) => secondsTo(graph, nodeId, cost));
  return {
    candidates,
    indexOf: new Map(candidates.map((id, i) => [id, i])),
    table: candidates.map((id) => Float64Array.from(seconds, (row) => row.get(id) ?? 3600)),
    weights: patients.map(({ weight }) => weight),
    places: patients.map(({ places }) => places),
  };
}
