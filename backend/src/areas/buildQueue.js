// Builds the maps of new areas in the background, one at a time. What is still open is in the database, so a restart
// goes on with it. When nothing new waits, maps of an older version are built again. Their areas stay open meanwhile.
// If OpenStreetMap refuses this server, the browser of an admin can download the roads: it borrows the map with lend(),
// and brings the roads with finish(). Whoever builds, all maps go through here, so none is built twice.

import { randomBytes } from 'node:crypto';
import { HttpError } from '../http/errors.js';
import { MAP_FORMAT } from './mapFormat.js';
import { AreaError, DownloadError, UploadError } from './osm.js';

export const MOST_TRIES = 5;
const WAIT_MS = [30_000, 2 * 60_000, 10 * 60_000, 30 * 60_000]; // after each failure. OpenStreetMap's servers are often busy
const RENEW_AGAIN_MS = 60_000; // after an open call was in the way
const RENEW_LATER_MS = 24 * 3600_000; // after an error that stays. The old map goes on
const TAKEN_MS = 15 * 60_000; // longer than a map can take
const LENT_MS = 5 * 60_000; // for two slow downloads and an upload. A browser that was closed blocks the map no longer than this

const openCall = () => new HttpError(409, 'OPEN_CALL', 'A call is open in this area. Its old map stays until the call has ended. Try again then.');
const taken = () => new HttpError(409, 'MAP_TAKEN', 'This map is being built already, by the server or in another window.');

/** A map that should be built: a new one, one that failed, or one from an older version. */
export const needsMap = ({ status, builtIn, mapFormat }) => !builtIn && (['PENDING', 'FAILED'].includes(status) || (status === 'READY' && !(mapFormat >= MAP_FORMAT)));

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
  let line = Promise.resolve(); // the builder needs much memory, so it works for one map at a time
  function alone(job) {
    const done = line.then(job);
    line = done.catch(() => {});
    return done;
  }

  const fieldsOf = ({ nodeCount, roadCount, signals, turnRules = null }) => ({
    status: 'READY', error: null, nodeCount, roadCount, signalCount: signals.length, turnRules, mapFormat: MAP_FORMAT, builtAt: new Date(now()), serverRefused: false, takenUntil: null, takenBy: null,
  });

  async function buildNew(area, roads) {
    onChange(area);
    const result = await build({ bbox: area.bbox, places: await placesOf(area), ...(roads && { roads }) });
    const changes = await settle(area, result);
    onChange(await areas.update(area.id, { ...changes, ...fieldsOf(result) }));
  }

  async function buildOne(area) {
    try {
      await buildNew(area);
    } catch (error) {
      const tries = (area.tries ?? 0) + 1;
      const isFinal = error instanceof AreaError || tries >= MOST_TRIES;
      onError(`The map of an area could not be built (try ${tries}): ${error.message}`);
      // Only if it still waits for this try. Somebody with "npm run build:areas" may have built the map meanwhile.
      const saved = await areas.move(area.id, 'BUILDING', {
        status: isFinal ? 'FAILED' : 'PENDING', error: error.message, tries, serverRefused: error instanceof DownloadError, nextTryAt: new Date(now() + waitMs[Math.min(tries, waitMs.length) - 1]),
      });
      if (saved) onChange(saved);
    }
  }

  const renewLater = (area, ms, changes) => areas.update(area.id, { ...changes, renewAt: new Date(now() + ms), takenUntil: null });

  /** Whatever happens, the area keeps a map that works. @returns {Promise<boolean>}  false: a call is open */
  async function buildAgain(area, roads) {
    if (await hasOpenCall(area)) return false;
    const result = await build({ bbox: area.bbox, places: await placesOf(area), before: await oldMapOf(area), ...(roads && { roads }) });
    return !stopped && replace(area, async () => {
      await areas.update(area.id, { ...await settle(area, result), ...fieldsOf(result), renewError: null, renewTries: 0 });
    });
  }

  async function renewOne(area) {
    try {
      if (!await buildAgain(area)) await renewLater(area, renewAgainMs);
    } catch (error) {
      const tries = (area.renewTries ?? 0) + 1;
      onError(`The older map of an area could not be built again (try ${tries}), so it stays: ${error.message}`);
      await renewLater(area, error instanceof AreaError ? RENEW_LATER_MS : waitMs[Math.min(tries, waitMs.length) - 1], { renewError: error.message, renewTries: tries, serverRefused: error instanceof DownloadError });
    }
  }

  /** @returns {Promise<boolean>}  false: nothing waits */
  async function buildNext() {
    if (stopped) return false;
    const area = await areas.takeNext(new Date(now()));
    if (area) { await buildOne(area); return true; }
    const old = await areas.takeOutdated(MAP_FORMAT, new Date(now()), new Date(now() + TAKEN_MS));
    if (old) await renewOne(old);
    return Boolean(old);
  }

  async function work() {
    while (await alone(buildNext)); // what a browser brought meanwhile comes in between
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

  /** With roads from a browser. Throws an HttpError that says what an admin can do. */
  async function buildUploaded(id, code, roads) {
    const before = await areas.findById(id);
    const area = stopped || !before ? null : await areas.takeLent(id, code, MAP_FORMAT, new Date(now() + TAKEN_MS));
    if (!area) throw taken();
    const isNew = area.status === 'BUILDING';
    let isDone = true;
    try {
      if (isNew) await buildNew(area, roads);
      else isDone = await buildAgain(area, roads);
    } catch (error) {
      onError(`A map could not be built from the roads of a browser: ${error.message}`);
      const reason = error instanceof UploadError ? {} : { [isNew ? 'error' : 'renewError']: error.message }; // wrong data says nothing about the area
      if (!isNew) await renewLater(area, RENEW_AGAIN_MS, reason);
      else {
        const saved = await areas.move(id, 'BUILDING', { ...reason, takenUntil: null, ...(error instanceof AreaError ? { status: 'FAILED', serverRefused: false } : { status: before.status }) });
        if (saved) onChange(saved);
      }
      throw error instanceof UploadError ? new HttpError(400, 'BAD_ROADS', error.message) : new HttpError(422, 'MAP_NOT_BUILT', `The map could not be built: ${error.message}`);
    }
    if (!isDone) { await renewLater(area, renewAgainMs); throw openCall(); }
    return areas.findById(id);
  }

  return {
    /**
     * For a browser that downloads the roads. Until it is done, or for 5 minutes, nobody else builds this map.
     * @returns {Promise<{ area: object, code: string }>}  the code belongs to this loan only
     */
    async lend(id) {
      const area = await areas.findById(id);
      if (!area || area.builtIn) throw new HttpError(404, 'NO_AREA', 'No area has that id');
      if (area.status === 'READY' && !needsMap(area)) throw new HttpError(409, 'MAP_READY', 'The map of this area is ready already.');
      if (area.status === 'READY' && await hasOpenCall(area)) throw openCall();
      const code = randomBytes(18).toString('base64url');
      if (!await areas.lend(id, code, MAP_FORMAT, new Date(now()), new Date(now() + LENT_MS))) throw taken();
      return { area, code };
    },
    /** Before a large upload is read. */
    async checkLoan(id, code) {
      if ((await areas.findById(id))?.takenBy !== code) throw taken();
    },
    /** @param {Uint8Array} roads  compressed, see uploadedRoads.js. @returns {Promise<object>}  the record of the area */
    finish: (id, code, roads) => alone(() => buildUploaded(id, code, roads)),
    /** The browser could not download the roads either. */
    giveBack: (id, code) => areas.giveBack(id, code),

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
        await alone(() => buildOne(area));
      }
      return Promise.all(done.map(areas.findById));
    },
    stop() { stopped = true; clearTimeout(timer); },
  };
}
