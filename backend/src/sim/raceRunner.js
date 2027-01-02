// Runs races in real time next to the live simulation.

import { createRace, isRaceFinished, stepRace } from '../core/race.js';
import { TICKS_PER_SECOND } from '../core/time.js';

const UPDATE_MS = 200; // 5 updates per second, like the live map
const MAX_RUNNING = 3;
const MAX_SIMULATED_SECONDS = 3 * 3600; // stops a race that can never finish
const KEEP_FINISHED_MS = 10 * 60 * 1000;

export function createRaceRunner({ graph, onUpdate, onFinish, onError }) {
  const races = new Map(); // id -> { id, race, timer, info }

  function stop(entry) {
    clearInterval(entry.timer);
    entry.timer = null;
  }

  function advance(entry) {
    const ticks = Math.round((UPDATE_MS / 1000) * TICKS_PER_SECOND * entry.info.speed);
    for (let i = 0; i < ticks && !isRaceFinished(entry.race); i++) entry.race = stepRace(graph, entry.race);
    if (isRaceFinished(entry.race)) {
      stop(entry);
      setTimeout(() => races.delete(entry.id), KEEP_FINISHED_MS).unref();
      onUpdate(entry);
      onFinish(entry);
    } else if (Math.max(...Object.values(entry.race.worlds).map((world) => world.simTime)) > MAX_SIMULATED_SECONDS) {
      throw new Error('The race did not finish in time');
    } else {
      onUpdate(entry);
    }
  }

  return {
    canStart: () => [...races.values()].filter(({ timer }) => timer).length < MAX_RUNNING,
    /** info is kept with the race: seed, speed, who started it and so on. */
    start(id, input, info) {
      const entry = { id, info, race: createRace(graph, input) };
      entry.timer = setInterval(() => {
        try {
          advance(entry);
        } catch (error) {
          stop(entry);
          races.delete(id);
          onError(error, entry);
        }
      }, UPDATE_MS);
      races.set(id, entry);
      return entry;
    },
    isRunning: () => [...races.values()].some(({ timer }) => timer),
    get: (id) => races.get(id),
    stopAll: () => { for (const entry of races.values()) stop(entry); },
  };
}
