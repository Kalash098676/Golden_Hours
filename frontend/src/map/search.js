// Finds an address anywhere. The text goes to Nominatim, a free service of OpenStreetMap, and only when somebody presses
// "Search": its rules allow one request per second and no suggestions while typing.
// https://operations.osmfoundation.org/policies/nominatim/

export const SEARCH_ORIGIN = 'https://nominatim.openstreetmap.org';
const WAIT_MS = 1100;
let last = 0;

/** @returns {Promise<{ name: string, position: number[] }[]>} */
export async function searchAddress(text, { ask = fetch, now = Date.now } = {}) {
  const words = text.trim();
  if (words.length < 3) throw new Error('Type at least 3 letters');
  if (now() - last < WAIT_MS) throw new Error('Please wait a second before the next search');
  last = now();
  let response;
  try {
    response = await ask(`${SEARCH_ORIGIN}/search?${new URLSearchParams({ q: words, format: 'jsonv2', limit: '5' })}`);
  } catch {
    throw new Error('The search does not answer. Tap your place on the map instead.');
  }
  if (!response.ok) throw new Error('The search is busy. Try again in a minute, or tap your place on the map.');
  return (await response.json()).map(({ display_name: name, lat, lon }) => ({ name, position: [Number(lat), Number(lon)] })).filter(({ position }) => position.every(Number.isFinite));
}
