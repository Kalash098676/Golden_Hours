// Downloads the roads for the map of a hospital in this browser, because OpenStreetMap refuses many servers.

import { SERVERS } from '../../../backend/src/areas/overpassServers.js';

const TIMEOUT_MS = 90_000;
const MOST_MB = 100;
const SHOW_EVERY_MB = 0.2;

/** Reads the answer piece by piece, so that the page can show how much has arrived. */
async function readText(response, onSize) {
  const decoder = new TextDecoder();
  const parts = [];
  let size = 0;
  let shown = 0;
  for (const reader = response.body.getReader(); ;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MOST_MB * 1e6) { reader.cancel().catch(() => {}); throw new Error('the answer is too large'); }
    if (size - shown >= SHOW_EVERY_MB * 1e6) { shown = size; onSize(size); }
    parts.push(decoder.decode(value, { stream: true }));
  }
  return parts.join('') + decoder.decode();
}

const REASONS = { 429: 'too many requests', 504: 'too busy' };

/**
 * Asks each server once, one after the other.
 * @param {string} query  from our server
 * @param {(text: string) => void} onProgress
 * @returns {Promise<object>}  the answer of OpenStreetMap
 */
export async function downloadRoads(query, onProgress, { ask = fetch, servers = SERVERS } = {}) {
  const failures = [];
  for (const server of servers) {
    const { host } = new URL(server);
    onProgress(`asking ${host}…`);
    try {
      const response = await ask(server, { method: 'POST', body: new URLSearchParams({ data: query }), signal: AbortSignal.timeout(TIMEOUT_MS), referrerPolicy: 'origin' });
      if (!response.ok) throw new Error(REASONS[response.status] ?? `error ${response.status}`);
      const data = JSON.parse(await readText(response, (bytes) => onProgress(`downloading, ${(bytes / 1e6).toFixed(1)} MB so far…`)));
      if (data.remark) throw new Error('too busy'); // then the list is not complete
      if (!data.elements?.length) throw new Error('no roads here');
      return data;
    } catch (error) {
      const reason = { TimeoutError: 'no answer in time', TypeError: 'no connection', SyntaxError: 'an answer that cannot be read' }[error.name] ?? error.message;
      failures.push(`${host}: ${reason}`);
    }
  }
  throw Object.assign(new Error(`The roads could not be downloaded (${failures.join('; ')}). Wait a few minutes, then try again.`), { isDownload: true });
}

/** Roads go on far outside the box. Their points there are not needed, and our server refuses them. */
export const cutTo = ({ south, west, north, east }, { osm3s, elements }) => ({
  osm3s: { timestamp_osm_base: osm3s?.timestamp_osm_base },
  elements: elements.filter(({ type, lat, lon }) => type !== 'node' || (lat >= south && lat <= north && lon >= west && lon <= east)),
});

/** @returns {Promise<Blob>} */
export async function pack(data) {
  if (typeof CompressionStream === 'undefined') throw new Error('This browser is too old to send a map. Update it, or use another one.');
  const packed = new Blob([JSON.stringify(data)]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Blob([await new Response(packed).arrayBuffer()], { type: 'application/gzip' });
}
