// Roads that the browser of an admin has downloaded, because OpenStreetMap refused this server. Nothing in them is
// trusted: everything is checked before a map is built from it. Runs in the thread of the map builder.

import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { ROAD_TYPES, UploadError } from './osm.js';

export const MOST_PACKED_MB = 8;
const MOST_UNPACKED_MB = 50; // 5 km around the middle of Mumbai needs 8 MB, and 1.4 MB compressed
const MOST_ELEMENTS = 500_000;
const MOST_POINTS = 2000; // of one road, a rule of OpenStreetMap
const MOST_MEMBERS = 1000; // of one turn rule
const MOST_TAGS = 300;
const MOST_LETTERS = 1000;

const isRoad = new RegExp(`^(${ROAD_TYPES})$`);
const isId = (value) => Number.isSafeInteger(value) && value > 0;
const isText = (value) => typeof value === 'string' && value.length <= MOST_LETTERS;
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isBetween = (value, low, high) => typeof value === 'number' && value >= low && value <= high;
function areTags(tags) {
  if (!isObject(tags)) return false;
  const values = Object.values(tags);
  return values.length <= MOST_TAGS && values.every(isText) && Object.keys(tags).every(isText);
}

const CHECKS = {
  node: ({ lat, lon, tags }, box) => isBetween(lat, box.south, box.north) && isBetween(lon, box.west, box.east) && (tags === undefined || areTags(tags)),
  way: ({ nodes, tags }) => Array.isArray(nodes) && nodes.length <= MOST_POINTS && nodes.every(isId) && areTags(tags) && isRoad.test(tags.highway),
  relation: ({ members, tags }) => areTags(tags) && tags.type === 'restriction' && Array.isArray(members) && members.length <= MOST_MEMBERS
    && members.every((member) => isObject(member) && ['node', 'way', 'relation'].includes(member.type) && isId(member.ref) && isText(member.role)),
};

/**
 * @param {Uint8Array} packed  an answer of Overpass to roadQuery(), without the points outside the box, compressed with gzip
 * @param {{ south, west, north, east }} box  that of the service area with its margin
 * @returns {Promise<{ elements: object[], osm3s?: object }>}
 */
export async function readRoads(packed, box) {
  let text;
  try {
    text = (await promisify(gunzip)(packed, { maxOutputLength: MOST_UNPACKED_MB * 1e6 })).toString('utf8');
  } catch (error) {
    throw new UploadError(error.code === 'ERR_BUFFER_TOO_LARGE' ? 'The uploaded roads are too large.' : 'The uploaded roads are damaged.');
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new UploadError('The uploaded roads are damaged.');
  }
  if (!isObject(data) || !Array.isArray(data.elements)) throw new UploadError('The uploaded data is no answer of OpenStreetMap.');
  if (data.remark) throw new UploadError('OpenStreetMap did not send all roads. Try again in a few minutes.');
  if (data.elements.length > MOST_ELEMENTS) throw new UploadError('The uploaded roads are too large.');
  const at = data.elements.findIndex((element) => !isObject(element) || !Object.hasOwn(CHECKS, element.type) || !isId(element.id) || !CHECKS[element.type](element, box));
  if (at >= 0) throw new UploadError(`The uploaded roads are not valid, or not from this area (entry ${at + 1}).`);
  const date = data.osm3s?.timestamp_osm_base;
  return { elements: data.elements, ...(isText(date) && !Number.isNaN(Date.parse(date)) && { osm3s: { timestamp_osm_base: date } }) };
}
