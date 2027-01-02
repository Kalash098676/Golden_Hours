// Puts the areas together: the queue that builds maps, the manager that runs them, and what a new area needs in the
// database. The server and the tests use the same one.

import { createRng } from '../core/rng.js';
import { createGraph } from '../core/routing/graph.js';
import { cycleSeconds, DEFAULT_TIMINGS } from '../core/signals/controller.js';
import { MAX_DISTANCE_FROM_ROAD_M } from '../http/validate.js';
import { createBuildQueue } from './buildQueue.js';
import { DEFAULT_AREA, widen } from './geometry.js';
import { createAreaManager } from './manager.js';
import { AreaError } from './osm.js';
import { createRuntime } from './runtime.js';

const NEAR_KM = 0.3; // as far as a place may be from the next road
/** Where calls are accepted: [south, west, north, east]. The margin of the map does not belong to it. */
function serviceBoxOf({ bbox }) {
  const { south, west, north, east } = widen(bbox, NEAR_KM);
  return [south, west, north, east];
}

/**
 * @param {object} deps.repos   { areas, graphs, of(areaId) }, `of` gives the repositories of one area
 * @param {object} deps.builtIn  { graph, demand, waitingSpots } of the default area
 * @param {(input) => Promise<object>} deps.build  buildInWorker(), or buildArea() in tests
 * @param {object} [deps.runtimeOptions]  more for createRuntime(), such as with a standby server
 * @param {(error) => void} [deps.onFatal]  instead of starting one area again: with real ambulances the whole server restarts
 * @param {(runtime) => void} [deps.onOpen]
 */
export function createAreaSystem({ repos, builtIn, build, config, getHub, tell, runtimeOptions = {}, onFatal, onOpen = () => {}, ...options }) {
  const { areas, graphs } = repos;
  const { areaMarginKm: marginKm = 0 } = config;
  /** The roads of this box are needed. */
  const roadBoxOf = ({ bbox }) => widen(bbox, marginKm);

  async function openRuntime(area, onCrash) {
    const isBuiltIn = area.id === DEFAULT_AREA;
    // No predictions: roads at their normal speed. The map has roads around the service area, but nobody is fetched there.
    const map = isBuiltIn ? builtIn : { graph: { ...createGraph(await graphs.load(area.graphFileId)), serviceBox: serviceBoxOf(area) } };
    const runtime = await createRuntime({ area, ...map, repos: repos.of(area.id), config: { ...config, ...(!isBuiltIn && { serviceArea: map.graph.serviceBox }) }, getHub, tell, onCrash: onFatal ?? onCrash, ...runtimeOptions });
    onOpen(runtime);
    runtime.start();
    return runtime;
  }

  const manager = createAreaManager({
    findArea: areas.findById, openRuntime, tell, maxLive: config.maxLiveAreas, maxRoads: config.maxLiveRoads, idleMs: (config.areaIdleMinutes ?? 10) * 60_000,
    countVisitors: (id) => getHub()?.count(id) ?? 0,
    onReopened(runtime, isOtherMap = false) {
      if (isOtherMap) getHub()?.broadcast({ type: 'area.changed', payload: {} }, runtime.id); // pages load the roads again
      getHub()?.broadcast(runtime.getSnapshot(), runtime.id);
    },
    ...options.manager,
  });

  const startsOf = async ({ id }) => {
    const own = repos.of(id);
    const [hospitals, ambulances] = await Promise.all([own.hospitals.listActive(), own.ambulances.listActive()]);
    return { own, list: [...hospitals.map((item) => ({ item, kind: 'hospital' })), ...ambulances.map((item) => ({ item, kind: 'ambulance' }))] };
  };

  const isSavedOpen = async (id) => (await repos.of(id).emergencies.listForRestore([])).length > 0;

  const queue = createBuildQueue({
    areas, build: (input) => build({ ...input, marginKm }), waitMs: options.waitMs, renewAgainMs: options.renewAgainMs, onChange: options.onBuild, onError: options.onError,
    placesOf: async (area) => (await startsOf(area)).list.map(({ item }) => item.position ?? null),
    oldMapOf: async (area) => ({ file: await graphs.loadFile(area.graphFileId), nodeIds: (await startsOf(area)).list.map(({ item, kind }) => (kind === 'hospital' ? item.nodeId : item.homeNodeId)) }),
    // A call can also be open in an area that could not start.
    hasOpenCall: async ({ id }) => manager.get(id)?.isBusy() || isSavedOpen(id),
    async replace({ id, graphFileId }, change) {
      const isDone = await manager.replace(id, async () => {
        if (await isSavedOpen(id)) return false;
        await change();
        return true;
      });
      // Nothing uses the old file now: the record names the new one.
      if (isDone) await graphs.remove(graphFileId).catch((error) => console.error(`An old map could not be deleted: ${error.message}`));
      return isDone;
    },

    /** The places of the hospital and its ambulances become crossings of the new map, and its signals get timings. */
    async settle(area, { nearest, signals, file }) {
      const { own, list } = await startsOf(area);
      list.forEach(({ item, kind }, i) => {
        if (!(nearest[i].meters <= MAX_DISTANCE_FROM_ROAD_M)) throw new AreaError(`${kind === 'hospital' ? 'The hospital' : `The starting place of ${item.code}`} is more than ${MAX_DISTANCE_FROM_ROAD_M} m away from the next road.`);
      });
      for (const [i, { item, kind }] of list.entries()) {
        const { nodeId } = nearest[i];
        if (kind === 'hospital') await own.hospitals.update(item.id, { nodeId });
        else await own.ambulances.update(item.id, { homeNodeId: nodeId });
      }
      const rng = createRng(signals.length + 1); // different starting points, so that the lights do not all change together
      const known = new Set((await own.signals.list()).map(({ junctionId }) => junctionId)); // an admin may have changed their timings
      const added = signals.filter(({ id }) => !known.has(id));
      if (added.length > 0) await own.signals.upsertMany(added.map(({ id, name }) => ({ junctionId: id, name, timings: DEFAULT_TIMINGS, offset: rng.int(0, cycleSeconds(DEFAULT_TIMINGS) - 1) })));
      return { graphFileId: await graphs.save(area.id, file) };
    },
  });

  return {
    manager, queue, areas, roadBoxOf,
    /** The built-in area, and every other one with a call that is still open. */
    async start(busyIds = []) {
      await manager.open(DEFAULT_AREA, true);
      for (const id of busyIds) {
        if (id === DEFAULT_AREA || !id) continue;
        await manager.open(id, true).catch((error) => { console.error(`Area ${id} could not start: ${error.message}`); tell?.('An area with an open call could not start.'); });
      }
    },
    async stop(options) {
      queue.stop();
      await manager.stopAll(options);
    },
  };
}
