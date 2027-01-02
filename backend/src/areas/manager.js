// Which areas run right now. An area starts when somebody needs it, and stops when nobody has used it for a while and no
// call is open. If one fails, it starts again alone, and the others do not notice.

import { HttpError } from '../http/errors.js';
import { DEFAULT_AREA } from './geometry.js';

const TRY_AGAIN_MS = 30_000;
const LEAVE_MS = 5000; // for requests that are being answered

/** What people may be told about an area that has no map yet. */
export const NOT_READY = {
  PENDING: 'The map of this hospital is being built. This can take a few minutes.',
  BUILDING: 'The map of this hospital is being built. This can take a few minutes.',
  FAILED: 'The map of this hospital could not be built. An administrator has to look at it.',
};

/** OpenStreetMap refused this server, and nobody is downloading the roads right now. Then an admin has to open the page "Manage". */
export const waitsForAdmin = ({ status, serverRefused = false, takenUntil = null }, now = Date.now()) => serverRefused && ['PENDING', 'FAILED'].includes(status) && !(takenUntil > now);
const WAITS_FOR_ADMIN = 'The map of this hospital is not ready yet. It is waiting for an administrator.';

/** Gives an area back when the answer is sent. The visitor can also have left while the area was still starting. */
export function releaseAfter(res, release) {
  if (res.closed) release();
  else res.once('close', release);
}

/** The area that belongs to a login. Only an admin may ask for another one. */
export const areaOf = (user, wanted = null) => (user.role === 'admin' && wanted ? wanted : user.areaId ?? DEFAULT_AREA);

/**
 * @param {(id: string) => Promise<object | null>} deps.findArea
 * @param {(area: object, onCrash: (error) => void) => Promise<object>} deps.openRuntime  gives a started one, see runtime.js
 * @param {(id: string) => number} deps.countVisitors  open live connections of an area
 * @param {(runtime, isOtherMap?: boolean) => void} deps.onReopened  after a failure or with a new map, for pages that are still open
 * @param {(text: string) => void} deps.tell   for the alert
 * @param {number} [deps.maxRoads]  of all running areas together: a large area needs ten times the memory of a small one
 */
export function createAreaManager({
  findArea, openRuntime, countVisitors = () => 0, onReopened = () => {}, tell = () => {}, maxLive = 6, maxRoads = Infinity, idleMs = 600_000, now = Date.now, tryAgainMs = TRY_AGAIN_MS, onError = console.error,
}) {
  const live = new Map(); // id -> { runtime, usedAt }
  const changing = new Map(); // id -> a promise while it starts or stops
  const broken = new Map(); // id -> until when it is left alone after it failed
  let stopped = false;
  let opening = Promise.resolve(); // one area after the other, so that two cannot take the same room

  const inUse = ({ runtime, holds }) => holds > 0 || runtime.isBusy() || countVisitors(runtime.id) > 0;

  /** Nothing else may start or stop this area at the same time. */
  function alone(id, action) {
    const done = (async () => { await changing.get(id)?.catch(() => {}); return action(); })();
    const entry = done.finally(() => { if (changing.get(id) === entry) changing.delete(id); });
    entry.catch(() => {});
    changing.set(id, entry);
    return entry;
  }

  const close = (id) => alone(id, async () => {
    const entry = live.get(id);
    if (!entry || inUse(entry)) return;
    live.delete(id);
    await entry.runtime.stop();
  });

  async function makeRoom({ roadCount = 0 }) {
    for (;;) {
      const others = [...live].filter(([id]) => id !== DEFAULT_AREA);
      const roads = others.reduce((sum, [, entry]) => sum + entry.roads, 0);
      // A single area always fits, however large it is.
      if (live.size < maxLive && (others.length === 0 || roads + roadCount <= maxRoads)) return;
      const [oldest] = others.filter(([, entry]) => !inUse(entry)).sort(([, a], [, b]) => a.usedAt - b.usedAt);
      if (!oldest) throw new HttpError(503, 'AREAS_FULL', 'This server is busy with other hospitals. Try again in a few minutes.');
      await close(oldest[0]);
    }
  }

  async function start(id, isNeeded) {
    if (live.has(id)) return live.get(id).runtime;
    if (stopped) throw new HttpError(503, 'STOPPING', 'The server is stopping');
    if ((broken.get(id) ?? 0) > now()) throw new HttpError(503, 'AREA_DOWN', 'This area has a problem right now. Try again in a minute.');
    const area = await findArea(id);
    if (!area) throw new HttpError(404, 'NO_AREA', 'No area has that id');
    if (area.status !== 'READY') throw new HttpError(409, 'AREA_NOT_READY', waitsForAdmin(area) ? WAITS_FOR_ADMIN : NOT_READY[area.status], { status: area.status });
    const turn = opening;
    let done;
    opening = new Promise((resolve) => { done = resolve; });
    await turn;
    try {
      if (!isNeeded) await makeRoom(area);
    } catch (error) {
      done();
      throw error;
    }
    try {
      const runtime = await openRuntime(area, (error) => restart(id, error));
      live.set(id, { runtime, usedAt: now(), holds: 0, roads: area.roadCount ?? 0 });
      broken.delete(id);
      return runtime;
    } catch (error) {
      broken.set(id, now() + tryAgainMs);
      throw error;
    } finally {
      done();
    }
  }

  function restart(id, error) {
    const entry = live.get(id);
    if (!entry || stopped) return;
    live.delete(id);
    onError(`Area ${id} stopped and starts again: ${error.message}`);
    tell('One area stopped because of an error and starts again. The others go on.');
    const again = async () => {
      try {
        onReopened(await start(id, true));
      } catch (failure) {
        onError(`Area ${id} could not start again: ${failure.message}`);
        if (!stopped) setTimeout(() => { if (!live.has(id) && !stopped) alone(id, again).catch(() => {}); }, tryAgainMs + 1).unref?.();
      }
    };
    alone(id, async () => {
      await entry.runtime.stop({ crashed: true }).catch((failure) => onError(failure.message));
      await again();
    });
  }

  /**
   * Changes what an area is built on, such as its map. Until that is done it does not run, and requests for it wait.
   * @param {() => Promise<boolean>} change  false: it was not changed after all
   * @returns {Promise<boolean>}  false: somebody uses it, for example for an open call
   */
  const replace = (id, change) => alone(id, async () => {
    const entry = live.get(id);
    if (stopped || entry?.runtime.isBusy()) return false;
    if (entry) {
      live.delete(id); // new requests wait from now on
      for (const end = Date.now() + LEAVE_MS; entry.holds > 0 && Date.now() < end;) await new Promise((resolve) => { setTimeout(resolve, 20); });
      if (stopped || entry.holds > 0 || entry.runtime.isBusy()) { // one of the last requests was a call
        live.set(id, entry);
        return false;
      }
      await entry.runtime.stop();
    }
    let isChanged = false;
    try {
      isChanged = await change();
    } finally {
      if (countVisitors(id) > 0 && !stopped) await start(id, true).then((runtime) => onReopened(runtime, isChanged), (error) => onError(`Area ${id} could not start again: ${error.message}`));
    }
    return isChanged;
  });

  /** Starts the area if it does not run, and marks it as used at the same moment, so that it cannot stop in between. */
  async function use(id, isNeeded, mark) {
    const found = () => {
      const entry = live.get(id);
      entry.usedAt = now();
      mark(entry);
      return entry;
    };
    if (live.has(id)) return found();
    return alone(id, async () => { await start(id, isNeeded); return found(); });
  }

  return {
    /** Throws an HttpError if the area cannot start. @param {boolean} [isNeeded]  also if there is no room, such as for an open call */
    open: async (id, isNeeded = false) => (await use(id, isNeeded, () => {})).runtime,
    /** For one request: the area does not stop before release() was called. @returns {Promise<{ runtime, release: () => void }>} */
    async enter(id) {
      const entry = await use(id, false, (used) => { used.holds += 1; });
      let held = true;
      return { runtime: entry.runtime, release() { if (held) { held = false; entry.holds -= 1; } } };
    },
    replace,
    /** Those that run now. */
    list: () => [...live.values()].map(({ runtime }) => runtime),
    get: (id) => live.get(id)?.runtime ?? null,
    /** Called about once a minute. The built-in area always runs. */
    async closeIdle() {
      for (const [id, entry] of [...live]) {
        if (id !== DEFAULT_AREA && !changing.has(id) && !inUse(entry) && now() - entry.usedAt >= idleMs) await close(id);
      }
    },
    async stopAll(options) {
      stopped = true;
      await Promise.all([...changing.values()].map((each) => each.catch(() => {})));
      await Promise.all([...live.values()].map(({ runtime }) => runtime.stop(options)));
      live.clear();
    },
  };
}
