// Builds maps with the help of this browser, one at a time. It goes on while an admin looks at other pages.

import { cutTo, downloadRoads, pack } from './downloadRoads.js';

const REST_MS = 60_000; // after all servers of OpenStreetMap failed. Asking again at once would only make it worse

/** @param {object} api  { borrowMap, uploadRoads, giveMapBack } from api/rest.js */
export function createMapHelper(api, { download = downloadRoads, now = Date.now } = {}) {
  let state = { id: null, text: '', error: '', done: '' }; // id: of the area whose map is being built
  let restUntil = 0;
  const tried = new Set(); // ids that were started by themselves. Never twice, so that nothing repeats for ever
  const listeners = new Set();
  const show = (changes) => { state = { ...state, ...changes }; listeners.forEach((listener) => listener()); };

  async function build({ id, name }) {
    if (state.id) return;
    if (now() < restUntil) { show({ error: 'OpenStreetMap is busy. Please wait a minute before the next try.', done: '' }); return; }
    const tell = (text) => show({ text: `${name}: ${text}` });
    show({ id, error: '', done: '' });
    tell('starting…');
    let code = null;
    try {
      const loan = await api.borrowMap(id);
      ({ code } = loan);
      const roads = await pack(cutTo(loan.box, await download(loan.query, tell)));
      tell(`uploading ${(roads.size / 1e6).toFixed(1)} MB, then our server builds the map…`);
      const { roadCount } = await api.uploadRoads(id, code, roads);
      show({ done: `The map of ${name} is ready, with ${roadCount.toLocaleString()} roads.` });
    } catch (error) {
      if (error.isDownload) restUntil = now() + REST_MS;
      if (code) await api.giveMapBack(id, code).catch(() => {}); // otherwise it stays taken for some minutes
      show({ error: `${name}: ${error.message}` });
    } finally {
      show({ id: null, text: '' });
    }
  }

  return {
    get: () => state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    build,
    /** Starts with the next map that our server could not download. @param {object[]} areas  from GET /api/areas */
    helpWith(areas) {
      if (state.id || now() < restUntil) return;
      const next = areas.find(({ id, serverRefused, isTaken, status, isOutdated }) => serverRefused && !isTaken && (status !== 'READY' || isOutdated) && !tried.has(id));
      if (!next) return;
      tried.add(next.id);
      build(next);
    },
  };
}
