// Runs many races with random conditions, because a single race proves little.

import { SPECIALTY_FOR_TYPE } from './dispatch.js';
import { createRace, isRaceFinished, stepRace } from './race.js';
import { createRng } from './rng.js';

/** A smaller difference than this is not worth calling a saving or a loss. */
export const SAME_SECONDS = 1;

/** Random conditions for each race. The same seed always gives the same list. */
export function planRaces(graph, { count, seed }) {
  const rng = createRng(seed);
  const nodeIds = [...graph.nodes.keys()];
  const types = Object.keys(SPECIALTY_FOR_TYPE);
  return Array.from({ length: count }, (_, i) => ({
    seed: i + 1,
    nodeId: rng.pick(nodeIds),
    type: rng.pick(types),
    severity: 1,
    clock: { dayType: rng.pick(['weekday', 'weekend']), startSeconds: rng.int(0, 23) * 3600 },
  }));
}

/** Runs one race to the end, as fast as the computer can. */
export function raceResults(graph, input) {
  let race = createRace(graph, input);
  while (!isRaceFinished(race)) race = stepRace(graph, race);
  return race.results;
}

/** One line of the saved experiment. */
export function runRace(graph, input) {
  const { normal, corridor } = raceResults(graph, input);
  return {
    seed: input.seed,
    type: input.type,
    dayType: input.clock.dayType,
    hour: input.clock.startSeconds / 3600,
    normalSeconds: round(normal.totalSeconds),
    corridorSeconds: round(corridor.totalSeconds),
    savedSeconds: round(normal.totalSeconds - corridor.totalSeconds),
    normalAtRed: round(normal.secondsAtRed),
    corridorAtRed: round(corridor.secondsAtRed),
  };
}

/** Averages, spread, and how often the corridor helped, changed nothing or hurt. */
export function summariseRaces(races) {
  const saved = races.map(({ savedSeconds }) => savedSeconds).sort((a, b) => a - b);
  const percent = races.map(({ savedSeconds, normalSeconds }) => (100 * savedSeconds) / normalSeconds);
  const { mean, margin } = meanWithMargin(saved);
  return {
    races: races.length,
    meanSavedSeconds: round(mean),
    confidence95: [round(mean - margin), round(mean + margin)],
    meanSavedPercent: round(average(percent)),
    medianSavedSeconds: round(quantile(saved, 0.5)),
    middleHalf: [round(quantile(saved, 0.25)), round(quantile(saved, 0.75))],
    leastSavedSeconds: saved[0],
    mostSavedSeconds: saved.at(-1),
    faster: saved.filter((value) => value >= SAME_SECONDS).length,
    same: saved.filter((value) => Math.abs(value) < SAME_SECONDS).length,
    slower: saved.filter((value) => value <= -SAME_SECONDS).length,
  };
}

/** The average, and how close the true average probably is to it (95% confidence). */
export function meanWithMargin(values) {
  const mean = average(values);
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1);
  return { mean, margin: 1.96 * Math.sqrt(variance / values.length) };
}

export const round = (value) => Math.round(value * 10) / 10;
export const average = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;

export function quantile(sorted, fraction) {
  const position = (sorted.length - 1) * fraction;
  const below = Math.floor(position);
  const above = Math.ceil(position);
  return sorted[below] + (sorted[above] - sorted[below]) * (position - below);
}
