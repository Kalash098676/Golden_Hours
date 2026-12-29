// Other drivers at the signals. Every road that leads into a signal has one
// queue. Vehicles arrive at a steady rate and leave at a fixed rate on green.
//
// Assumptions. None of these numbers were measured in Bengaluru:
// - PEAK_ARRIVALS vehicles per hour and direction at the busiest hour. Other
//   hours follow the same made-up rush hours as the traffic model in ml/.
// - Each lane lets 1800 vehicles per hour through on green, and none on yellow
//   or red. LANES are assumed, because the map data does not have them.
// - Vehicles are counted as fractions and arrive evenly, without randomness.
// - A queue takes no space: it never blocks the junction behind it. Drivers do
//   not choose another road, and signals do not feed each other.

import { TICK_SECONDS } from '../time.js';
import { hourOfDay } from '../traffic/travelTimes.js';
import { cycleSeconds, isGreenFor, stepSignal } from './controller.js';

export const PEAK_ARRIVALS = { primary: 1000, secondary: 800, tertiary: 400, other: 120 }; // vehicles per hour
export const LANES = { primary: 2, secondary: 2, tertiary: 1, other: 1 };
export const LEAVING_PER_LANE = 0.5; // vehicles per second of green
const QUIET_SHARE = 0.1; // the least traffic at night, as a share of the peak
const WARM_UP_CYCLES = 5;
const ROUNDING = 1e-6; // fractions of vehicles do not add up exactly

const typeOf = ({ roadType }) => {
  const type = roadType.replace('_link', '');
  return type in LANES ? type : 'other';
};
export const lanesOf = (edge) => LANES[typeOf(edge)];

// The same shapes as busyness() in ml/traffic_model.py.
const hill = (hour, centre, width, height) => height * Math.exp(-((hour - centre) ** 2) / (2 * width ** 2));
const BUSYNESS = {
  weekday: (hour) => hill(hour, 9.5, 1.3, 1) + hill(hour, 18.5, 1.8, 1.2) + hill(hour, 14, 3, 0.35),
  weekend: (hour) => hill(hour, 13, 3, 0.45) + hill(hour, 19, 2, 0.7),
};
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const BUSIEST = Math.max(...HOURS.map(BUSYNESS.weekday));
// Worked out once, because the queues need it on every tick.
const SHARES = Object.fromEntries(Object.entries(BUSYNESS).map(([dayType, busyness]) => (
  [dayType, HOURS.map((hour) => QUIET_SHARE + (1 - QUIET_SHARE) * (busyness(hour) / BUSIEST))]
)));

/** Vehicles per second that arrive on this road. */
export const arrivalRate = (edge, { dayType, hour }) => (SHARES[dayType][hour] * PEAK_ARRIVALS[typeOf(edge)]) / 3600;

const remembered = new WeakMap(); // graph -> what never changes about its queues

/** One entry per road into a signal. Plain numbers, because every tick needs all of them. */
export function approachesOf(graph) {
  let approaches = remembered.get(graph);
  if (!approaches) {
    const signalIndex = new Map(graph.junctions.list.map(({ id }, i) => [id, i])); // the order of world.signals
    const list = [...graph.junctions.entries].map(([edgeId, { junctionId, phase }]) => {
      const edge = graph.edges.get(edgeId);
      return {
        edgeId, phase,
        signal: signalIndex.get(junctionId),
        peakPerTick: (PEAK_ARRIVALS[typeOf(edge)] / 3600) * TICK_SECONDS,
        leavingPerTick: lanesOf(edge) * LEAVING_PER_LANE * TICK_SECONDS,
      };
    });
    approaches = { list, indexOf: new Map(list.map(({ edgeId }, i) => [edgeId, i])) };
    remembered.set(graph, approaches);
  }
  return approaches;
}

/** Vehicles that ever arrived at, and ever left, the end of this road. */
export function queueAt(graph, { arrived, left }, edgeId) {
  const i = approachesOf(graph).indexOf.get(edgeId);
  return { arrived: arrived[i], left: left[i] };
}

/**
 * Queues as they are after some normal cycles, because a real street is not
 * empty when an ambulance appears. After whole cycles, every signal is back
 * where it started.
 * @param {number} factor  1 = the assumed traffic, 0.5 = half of it
 */
export function createQueues(graph, world, factor = 1) {
  const count = approachesOf(graph).list.length;
  let queues = { factor, delaySeconds: 0, arrived: new Float64Array(count), left: new Float64Array(count) };
  const longest = Math.max(0, ...world.signals.map(({ timings }) => cycleSeconds(timings)));
  let { signals } = world;
  for (let i = 0; i < (WARM_UP_CYCLES * longest) / TICK_SECONDS; i++) {
    signals = signals.map((signal) => stepSignal(signal));
    queues = stepQueues(graph, world, signals, queues);
  }
  return { ...queues, delaySeconds: 0 };
}

/** One tick for every queue. delaySeconds adds up the waiting of all vehicles. */
export function stepQueues(graph, world, signals, { factor, delaySeconds, arrived, left }) {
  const { list } = approachesOf(graph);
  const share = factor * SHARES[world.clock.dayType][hourOfDay(world)];
  const next = { factor, delaySeconds, arrived: arrived.slice(), left: left.slice() };
  let waiting = 0;
  for (let i = 0; i < list.length; i++) {
    const { signal, phase, peakPerTick, leavingPerTick } = list[i];
    next.arrived[i] += share * peakPerTick;
    if (isGreenFor(signals[signal], phase)) next.left[i] = Math.min(next.arrived[i], left[i] + leavingPerTick);
    waiting += next.arrived[i] - next.left[i];
  }
  next.delaySeconds += waiting * TICK_SECONDS;
  return next;
}

/** True when everyone who arrived before the ambulance has left. */
export const isCleared = ({ left }, arrivedBefore) => left >= arrivedBefore - ROUNDING;
