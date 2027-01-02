// Downloads the roads of any box from OpenStreetMap and turns them into a road graph. Used by "npm run import:osm" and
// by the queue that builds the map of a new hospital.

import { buildGraph } from '../core/routing/buildGraph.js';
import { SERVERS } from './overpassServers.js';

export const ROAD_TYPES =
  'motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|' +
  'motorway_link|trunk_link|primary_link|secondary_link|tertiary_link';
// Says what this is, without naming a person. The servers ask for that.
export const USER_AGENT = 'hospital-area-import/1.0 (downloads the roads of one small area, once)';
const TIMEOUT_MS = 90_000;

/** Trying again cannot help, for example because there are no roads. */
export class AreaError extends Error { name = 'AreaError'; }
/** No server of OpenStreetMap gave the roads to this computer. Another one may get them. */
export class DownloadError extends Error { name = 'DownloadError'; }
/** What a browser has sent cannot be used. */
export class UploadError extends Error { name = 'UploadError'; }

/** The roads, their points, and the turn rules that name one of these roads. */
export function roadQuery({ south, west, north, east }) {
  return `[out:json][timeout:60];way["highway"~"^(${ROAD_TYPES})$"](${[south, west, north, east].join(',')})->.roads;.roads out body;node(w.roads);out body qt;rel(bw.roads)["type"="restriction"];out body;`;
}

/** An own or paid server comes first. The public ones still help if it fails. @param {string | null} own  OVERPASS_URL */
export const serversWith = (own) => [...(own ? [own] : []), ...SERVERS];

/** Asks one server after the other. @param {typeof fetch} [options.ask]  tests give made-up answers */
export async function downloadRoads(bbox, { ask = fetch, servers = SERVERS, warn = console.warn } = {}) {
  let empty = 0;
  for (const server of servers) {
    try {
      const response = await ask(server, {
        method: 'POST',
        headers: { 'User-Agent': USER_AGENT },
        body: new URLSearchParams({ data: roadQuery(bbox) }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      // A server that is too busy also answers with an empty list, but then it says so in "remark".
      if (!data.elements?.length && !data.remark) empty += 1;
      if (!data.elements?.length || data.remark) throw new Error(data.remark ?? 'no roads returned');
      return data;
    } catch (error) {
      // "fetch failed" says nothing. The cause does, such as ECONNREFUSED if a server refuses this address.
      // Only its name: the address of a paid server can contain a key.
      warn(`${new URL(server).host} failed: ${error.message}${error.cause ? ` (${error.cause.code ?? error.cause.message})` : ''}`);
    }
  }
  if (empty === servers.length) throw new AreaError('OpenStreetMap has no roads here.');
  throw new DownloadError('All OpenStreetMap servers failed. Try again in a few minutes.');
}

/** @returns {{ meta: object, nodes: object[], edges: object[], bannedTurns: [string, string][], turnRules: object }}  like data/graph.json, which has no rules */
export function graphFrom(data, bbox) {
  const meta = {
    source: 'OpenStreetMap contributors',
    license: 'ODbL, https://www.openstreetmap.org/copyright',
    dataDate: data.osm3s?.timestamp_osm_base ?? null,
    bbox,
  };
  return { meta, ...buildGraph(data.elements, bbox) };
}

export const importRoads = async (bbox, options) => graphFrom(await downloadRoads(bbox, options), bbox);
