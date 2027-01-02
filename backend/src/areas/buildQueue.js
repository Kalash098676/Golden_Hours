// Builds the maps of new areas in the background, one at a time. What is still open is in the database, so a restart
// goes on with it.

import { AreaError } from './osm.js';

export const MOST_TRIES = 5;
const WAIT_MS = [30_000, 2 * 60_000, 10 * 60_000, 30 * 60_000]; // after each failure. OpenStreetMap's servers are often busy

/**
 * @param {object} deps.areas   from db/repositories/areas.js
 * @param {(input: { bbox, places }) => Promise<object>} deps.build  buildArea() or buildInWorker()
 * @param {(area) => Promise<number[][]>} deps.placesOf  what has to be near a road
 * @param {(area, result) => Promise<object>} deps.settle  saves what the area needs, returns the fields for its record. An AreaError is final
 * @param {(area) => void} deps.onChange  the record after each change
 */
export function createBuildQueue({ areas, build, placesOf = async () => [], settle, onChange = () => {}, waitMs = WAIT_MS, onError = console.error, now = Date.now }) {
  let running = null;
  let stopped = false;
  let timer = null;

  async function buildOne(area) {
    onChange(area);
    try {
      const result = await build({ bbox: area.bbox, places: await placesOf(area) });
      const changes = await settle(area, result);
      onChange(await areas.update(area.id, {
        ...changes, status: 'READY', error: null, nodeCount: result.nodeCount, roadCount: result.roadCount, signalCount: result.signals.length, builtAt: new Date(now()),
      }));
    } catch (error) {
      const tries = (area.tries ?? 0) + 1;
      const isFinal = error instanceof AreaError || tries >= MOST_TRIES;
      onError(`The map of an area could not be built (try ${tries}): ${error.message}`);
      onChange(await areas.update(area.id, {
        status: isFinal ? 'FAILED' : 'PENDING', error: error.message, tries, nextTryAt: new Date(now() + waitMs[Math.min(tries, waitMs.length) - 1]),
      }));
    }
  }

  async function work() {
    for (;;) {
      const area = stopped ? null : await areas.takeNext(new Date(now()));
      if (!area) break;
      await buildOne(area);
    }
    const next = stopped ? null : await areas.nextTryAt();
    clearTimeout(timer);
    if (next && !stopped) timer = setTimeout(wake, Math.min(Math.max(50, next - now()), 2 ** 31 - 1)).unref();
  }

  /** Looks for work, if it is not working already. */
  let again = false;
  function wake() {
    if (running) { again = true; return running; }
    running = work()
      .catch((error) => {
        onError(`The queue of maps stopped: ${error.message}`);
        if (!stopped) timer = setTimeout(wake, 30_000).unref(); // such as a database that is down
      })
      .finally(() => {
        running = null;
        if (again && !stopped) { again = false; wake(); }
      });
    return running;
  }

  return {
    /** After a start: what the server before this one was building starts again. */
    async start() {
      await areas.releaseUnfinished();
      wake();
    },
    wake,
    stop() { stopped = true; clearTimeout(timer); },
  };
}
