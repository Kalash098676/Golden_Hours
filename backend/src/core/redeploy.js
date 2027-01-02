// Decides when free ambulances drive to other spots, because the time of day
// changed or because others are busy. A move must be worth its cost.

import { canDispatch } from './duty.js';
import { blockOf, createDemand, driveTable, hoursOf } from './demand.js';
import { departure } from './movement.js';
import { busyShare, chooseBest, createObjective } from './optimizer.js';
import { waitingSpot } from './placement.js';
import { mainRoadNodes } from './routing/graph.js';
import { secondsFrom } from './routing/search.js';
import { hourOfDay, travelTimesNow } from './traffic/travelTimes.js';

/** Moving must improve the objective by at least this, and more when the drive is long. */
export const MOVE_RULE = { minGainSeconds: 5, perDrivenSecond: 0.02 };

/**
 * Remembers the best spots for every part of the day and number of ambulances.
 * @param {object} data      data/demand.json
 * @param {object} settings  { useBusy, gapSeconds, fairShare } the parts of the objective
 * @param {object} [settings.saved]  data/waitingSpots.json, so that nothing has to be planned while running
 */
export function createPlanner(graph, data, { useBusy = true, gapSeconds = 0, fairShare = 0, saved } = {}) {
  const demand = createDemand(graph, data);
  const candidates = mainRoadNodes(graph);
  const drives = new Map();
  const objectives = new Map();
  const plans = new Map();
  const remember = (map, key, make) => {
    if (!map.has(key)) map.set(key, make());
    return map.get(key);
  };

  function driveOf(dayType, block) {
    return remember(drives, `${dayType} ${block}`, () => {
      const hours = hoursOf(block);
      return driveTable(graph, demand.patients({ dayType, hours }), candidates, { dayType, hour: hours[1] });
    });
  }
  function objectiveOf(dayType, block, count) {
    return remember(objectives, `${dayType} ${block} ${count}`, () => createObjective(driveOf(dayType, block), {
      busy: useBusy ? busyShare(demand.callsPerHour({ dayType, hours: hoursOf(block) }), count) : 0, gapSeconds, fairShare,
    }));
  }
  return {
    candidates,
    /** Node ids of the best waiting spots. */
    spots: (dayType, block, count) => remember(plans, `${dayType} ${block} ${count}`, () => (
      saved?.spots[dayType][block]?.[count - 1] ?? chooseBest(objectiveOf(dayType, block, count), candidates.length, count).map((i) => candidates[i])
    )),
    /** The objective in seconds, or null if an ambulance does not stand at a main road, where we know all drives. */
    rate(dayType, block, nodeIds) {
      const { indexOf } = driveOf(dayType, block);
      const indexes = nodeIds.map((id) => indexOf.get(id));
      return indexes.includes(undefined) ? null : objectiveOf(dayType, block, nodeIds.length)(indexes);
    },
  };
}

const TRY_ALL = 8;

/** Which ambulance goes to which spot, with the least driving altogether. seconds[ambulance][spot] */
export function assign(seconds) {
  const count = seconds.length;
  if (count > TRY_ALL) return assignMany(seconds);
  let best = { total: Infinity, spots: null };
  const used = Array(count).fill(false);
  const current = [];
  (function next(i, total) {
    if (total >= best.total) return;
    if (i === count) {
      best = { total, spots: [...current] };
      return;
    }
    for (let spot = 0; spot < count; spot++) {
      if (used[spot]) continue;
      used[spot] = true;
      current[i] = spot;
      next(i + 1, total + seconds[i][spot]);
      used[spot] = false;
    }
  })(0, 0);
  return best;
}

/** For large fleets: a first guess, then two ambulances swap as long as that helps. Very good, but not always the best. */
function assignMany(seconds) {
  const spots = seconds.map((_, i) => i);
  for (let improved = true; improved;) {
    improved = false;
    for (let a = 0; a < spots.length; a++) {
      for (let b = a + 1; b < spots.length; b++) {
        const change = seconds[a][spots[b]] + seconds[b][spots[a]] - seconds[a][spots[a]] - seconds[b][spots[b]];
        if (change >= -1e-6) continue;
        [spots[a], spots[b]] = [spots[b], spots[a]];
        improved = true;
      }
    }
  }
  return { total: spots.reduce((sum, spot, i) => sum + seconds[i][spot], 0), spots };
}

/**
 * Where each free ambulance should go now. Ambulances that should stay are left out.
 * @returns {{ ambulanceId: string, nodeId: string }[]}
 */
export function planMoves(graph, world, planner, rule = MOVE_RULE) {
  const free = world.ambulances.filter(canDispatch);
  if (free.length === 0) return [];
  const { dayType } = world.clock;
  const block = blockOf(hourOfDay(world));
  const spots = planner.spots(dayType, block, free.length);
  const cost = travelTimesNow(graph, world);
  const seconds = free.map((ambulance) => {
    const start = departure(graph, ambulance, cost);
    const from = secondsFrom(graph, start.nodeId, cost, start.arrivedBy);
    return spots.map((id) => start.seconds + (from.get(id) ?? 3600));
  });
  const { total, spots: chosen } = assign(seconds);
  const waiting = free.map((ambulance) => waitingSpot(graph, ambulance));
  const now = planner.rate(dayType, block, waiting);
  const gain = now === null ? Infinity : now - planner.rate(dayType, block, spots);
  if (gain < rule.minGainSeconds + (rule.perDrivenSecond * total) / free.length) return [];
  return free.map(({ id }, i) => ({ ambulanceId: id, nodeId: spots[chosen[i]] })).filter(({ nodeId }, i) => nodeId !== waiting[i]);
}
