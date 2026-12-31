// Connects the pure engine to real time: decides how many ticks to run and
// when to broadcast. The engine itself knows nothing about clocks.

import {
  addCongestion, atRealTime, createEmergency, removeCongestion, tick, updateClock, updateCorridor, updateSignalTimings,
} from '../core/engine.js';
import { createAutoMove } from '../core/autoMove.js';
import { createShadowCall } from '../core/shadow.js';
import { RuleError } from '../core/errors.js';
import { TICK_SECONDS } from '../core/time.js';

const LOOP_MS = 50;
const BROADCAST_MS = 200; // 5 updates per second
const MAX_CATCH_UP_SECONDS = 0.5;

/**
 * @param {object} [planner]  from core/redeploy.js. Without it, ambulances cannot move by themselves.
 * @param {() => boolean} [mayDecide]  false while another server could lead, see leadership.js. Then nothing moves
 * @param {object} [clock]    from realClock.js, for real ambulances. Without it, time is simulated.
 */
export function createSimRunner({ graph, world, speed = 1, planner = null, realOnly = false, clock = null, onState, onEvents, onError, onProblem = () => {}, mayDecide = () => true }) {
  let currentWorld = world;
  let paused = false;
  let timer = null;
  let lastTime = 0;
  let unspentSeconds = 0; // simulated time owed but not yet run
  let sinceBroadcast = 0;
  let autoMove = null;

  /** Runs whole ticks for the real time that passed. Exported for tests. */
  function step(elapsedMs) {
    if (!mayDecide()) return;
    refreshTime();
    if (!paused) {
      // After a freeze (such as laptop sleep), skip ahead instead of racing.
      const realSeconds = Math.min(elapsedMs / 1000, MAX_CATCH_UP_SECONDS);
      unspentSeconds += realSeconds * speed;
      // Higher speed means MORE ticks, never bigger ones, so results match.
      while (unspentSeconds >= TICK_SECONDS - 1e-9) {
        const result = tick(graph, currentWorld, { isolate: realOnly });
        currentWorld = result.world;
        result.failures.forEach(onProblem);
        if (result.events.length > 0) tell(() => onEvents(result.events));
        unspentSeconds -= TICK_SECONDS;
        if (autoMove && currentWorld.tick % 10 === 0) apply(autoMove(currentWorld));
      }
    }
    sinceBroadcast += elapsedMs;
    if (sinceBroadcast >= BROADCAST_MS) {
      sinceBroadcast %= BROADCAST_MS;
      tell(() => onState(currentWorld));
    }
  }

  let lastProblem = '';
  /** A message that cannot be made or sent must not stop calls of real patients. The same problem is reported once. */
  function tell(send) {
    if (!realOnly) {
      send();
      return;
    }
    try {
      send();
    } catch (error) {
      if (error.message !== lastProblem) onProblem(error);
      lastProblem = error.message;
    }
  }

  function refreshTime() {
    if (clock) apply(atRealTime(currentWorld, clock.now(currentWorld.emergencies.length === 0)));
  }

  /** The world for a command. After a stall its time would still be the old one. */
  function worldNow() {
    refreshTime();
    return currentWorld;
  }

  /** Commands run between ticks, so they never see a half-finished world. */
  function apply(result) {
    if (!mayDecide()) throw new RuleError('This server does not lead right now. Use the paper process.', 'STANDBY');
    currentWorld = result.world;
    if (result.events.length > 0) tell(() => onEvents(result.events));
    return result;
  }

  const getSettings = () => ({
    paused,
    speed,
    realOnly,
    ...(currentWorld.shadow && { shadow: true }),
    corridorEnabled: currentWorld.corridor.enabled,
    corridorThreshold: currentWorld.corridor.thresholdSeconds,
    dayType: currentWorld.clock.dayType,
    autoMove: autoMove !== null,
  });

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
    createEmergency: (input) => apply((currentWorld.shadow ? createShadowCall : createEmergency)(graph, worldNow(), input)).emergency,
    addCongestion: (input) => apply(addCongestion(graph, worldNow(), input)).congestion,
    /** Applies any change: a function from the current world to { world, events }. */
    change: (makeChange) => { apply(makeChange(worldNow())); },
    removeCongestion: (id) => { apply(removeCongestion(currentWorld, id)); },
    getWorld: () => currentWorld,
    getSettings,
    updateSignalTimings(junctionId, timings) {
      currentWorld = updateSignalTimings(currentWorld, junctionId, timings);
    },
    updateSettings(changes) {
      paused = changes.paused ?? paused;
      speed = changes.speed ?? speed;
      if (changes.autoMove !== undefined) autoMove = changes.autoMove && planner ? createAutoMove(graph, planner) : null;
      currentWorld = updateCorridor(currentWorld, {
        enabled: changes.corridorEnabled ?? currentWorld.corridor.enabled,
        thresholdSeconds: changes.corridorThreshold ?? currentWorld.corridor.thresholdSeconds,
      });
      if (changes.hour !== undefined || changes.dayType !== undefined) {
        apply(updateClock(currentWorld, { hour: changes.hour, dayType: changes.dayType }));
      }
      return getSettings();
    },
  };
}
