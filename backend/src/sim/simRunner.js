// Connects the pure engine to real time: decides how many ticks to run and
// when to broadcast. The engine itself knows nothing about clocks.

import { TICK_SECONDS, tick } from '../core/engine.js';

const LOOP_MS = 50;
const BROADCAST_MS = 200; // 5 updates per second
const MAX_CATCH_UP_SECONDS = 0.5;

export function createSimRunner({ graph, world, speed = 1, onState, onError }) {
  let currentWorld = world;
  let paused = false;
  let timer = null;
  let lastTime = 0;
  let unspentSeconds = 0; // simulated time owed but not yet run
  let sinceBroadcast = 0;

  /** Runs whole ticks for the real time that passed. Exported for tests. */
  function step(elapsedMs) {
    if (!paused) {
      // After a freeze (such as laptop sleep), skip ahead instead of racing.
      const realSeconds = Math.min(elapsedMs / 1000, MAX_CATCH_UP_SECONDS);
      unspentSeconds += realSeconds * speed;
      // Higher speed means MORE ticks, never bigger ones, so results match.
      while (unspentSeconds >= TICK_SECONDS - 1e-9) {
        currentWorld = tick(graph, currentWorld).world;
        unspentSeconds -= TICK_SECONDS;
      }
    }
    sinceBroadcast += elapsedMs;
    if (sinceBroadcast >= BROADCAST_MS) {
      sinceBroadcast %= BROADCAST_MS;
      onState(currentWorld);
    }
  }

  function stop() {
    clearInterval(timer);
    timer = null;
  }

  return {
    step,
    stop,
    start() {
      if (timer) return;
      lastTime = performance.now();
      timer = setInterval(() => {
        const now = performance.now();
        const elapsed = now - lastTime;
        lastTime = now;
        try {
          step(elapsed);
        } catch (error) {
          stop(); // a broken world must not keep running
          onError(error);
        }
      }, LOOP_MS);
    },
    getWorld: () => currentWorld,
    getSettings: () => ({ paused, speed }),
    updateSettings(changes) {
      paused = changes.paused ?? paused;
      speed = changes.speed ?? speed;
      return { paused, speed };
    },
  };
}
