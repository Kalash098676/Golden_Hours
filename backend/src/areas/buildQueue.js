// Builds the maps of new areas in the background, one at a time. What is still open is in the database, so a restart
// goes on with it. When nothing new waits, maps of an older version are built again. Their areas stay open meanwhile.

import { MAP_FORMAT } from './mapFormat.js';
import { AreaError } from './osm.js';

export const MOST_TRIES = 5;
const WAIT_MS = [30_000, 2 * 60_000, 10 * 60_000, 30 * 60_000]; // after each failure. OpenStreetMap's servers are often busy
const RENEW_AGAIN_MS = 60_000; // after an open call was in the way
const RENEW_LATER_MS = 24 * 3600_000; // after an error that stays. The old map goes on
const TAKEN_MS = 15 * 60_000; // longer than a map can take

/**
 * @param {object} deps.areas   from db/repositories/areas.js
 * @param {(input: { bbox, places }) => Promise<object>} deps.build  buildArea() or buildInWorker()
 * @param {(area) => Promise<number[][]>} deps.placesOf  what has to be near a road
 * @param {(area, result) => Promise<object>} deps.settle  saves what the area needs, returns the fields for its record. An AreaError is final
 * @param {(area) => Promise<object>} [deps.oldMapOf]  what build() needs to know about the map that is replaced
 * @param {(area) => Promise<boolean>} [deps.hasOpenCall]
 * @param {(area, change: () => Promise<void>) => Promise<boolean>} [deps.replace]  runs `change` while nobody uses the area. False: a call is open
 * @param {(area) => void} deps.onChange  the record after each change
 */
export function createBuildQueue({ areas, build, placesOf = async () => [], settle, onChange = () => {}, oldMapOf = async () => undefined, hasOpenCall = async () => false,
  replace = async (area, change) => { await change(); return true; }, renewAgainMs = RENEW_AGAIN_MS, waitMs = WAIT_MS, onError = console.error, now = Date.now }) {
  let running = null;
  let stopped = false;
  let timer = null;

  const fieldsOf = ({ nodeCount, roadCount, signals, turnRules = null }) => ({
    status: 'READY', error: null, nodeCount, roadCount, signalCount: signals.length, turnRules, mapFormat: MAP_FORMAT, builtAt: new Date(now()),
  });

  async function buildOne(area) {
    onChange(area);
    try {
      const result = await build({ bbox: area.bbox, places: await placesOf(area) });
      const changes = await settle(area, result);
      onChange(await areas.update(area.id, {
        ...changes, ...fieldsOf(result),
      }));
    } catch (error) {
      const tries = (area.tries ?? 0) + 1;
      const isFinal = error instanceof AreaError || tries >= MOST_TRIES;
      onError(`The map of an area could not be built (try ${tries}): ${error.message}`);
      // Only if it still waits for this try. Somebody with "npm run build:areas" may have built the map meanwhile.
      const saved = await areas.move(area.id, 'BUILDING', {
        status: isFinal ? 'FAILED' : 'PENDING', error: error.message, tries, nextTryAt: new Date(now() + waitMs[Math.min(tries, waitMs.length) - 1]),
      });
      if (saved) onChange(saved);
    }
  }

  /** Whatever happens, the area keeps a map that works. */
  async function renewOne(area) {
    const later = (ms, changes) => areas.update(area.id, { ...changes, renewAt: new Date(now() + ms) });
    try {
      if (await hasOpenCall(area)) { await later(renewAgainMs); return; }
      const result = await build({ bbox: area.bbox, places: await placesOf(area), before: await oldMapOf(area) });
      const isDone = !stopped && await replace(area, async () => {
        await areas.update(area.id, { ...await settle(area, result), ...fieldsOf(result), renewError: null, renewTries: 0 });
      });
      if (!isDone) await later(renewAgainMs);
    } catch (error) {
      const tries = (area.renewTries ?? 0) + 1;
      onError(`The older map of an area could not be built again (try ${tries}), so it stays: ${error.message}`);
      await later(error instanceof AreaError ? RENEW_LATER_MS : waitMs[Math.min(tries, waitMs.length) - 1], { renewError: error.message, renewTries: tries });
    }
  }

  async function work() {
    for (;;) {
      const area = stopped ? null : await areas.takeNext(new Date(now()));
      if (area) { await buildOne(area); continue; }
      const old = stopped ? null : await areas.takeOutdated(MAP_FORMAT, new Date(now()), new Date(now() + TAKEN_MS));
      if (!old) break;
      await renewOne(old);
    }
    const [next = null] = stopped ? [] : (await Promise.all([areas.nextTryAt(), areas.nextOutdatedAt(MAP_FORMAT)])).filter(Boolean).sort((a, b) => a - b);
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
    /**
     * Builds every map that waits or has failed once, without waiting for its next time. For scripts/buildAreas.js.
     * @returns {Promise<object[]>}  the records afterwards
     */
    async buildWaiting() {
      const done = [];
      for (let area; (area = await areas.takeWaiting(done));) {
        done.push(area.id);
        await buildOne(area);
      }
      return Promise.all(done.map(areas.findById));
    },
    stop() { stopped = true; clearTimeout(timer); },
  };
}
