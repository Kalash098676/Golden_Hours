// Where the background of the map comes from. The public tiles of OpenStreetMap are fine for a small demo, but
// their rules do not promise any service. For real use, set VITE_TILE_URL to a paid provider when building.
// vite.config.js uses this too, because the page may load pictures only from there.

const OSM = {
  url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
};
const escape = (text) => text.replace(/[&<>"]/g, (sign) => `&#${sign.charCodeAt(0)};`);

/**
 * @param {Record<string, string | undefined>} env  VITE_TILE_URL such as https://tiles.example.com/{z}/{x}/{y}.png?key=…
 *   and VITE_TILE_CREDIT, the name that the provider wants to see on the map
 */
export function tilesFrom(env = {}) {
  const url = env.VITE_TILE_URL?.trim();
  if (!url) return { ...OSM, origin: 'https://tile.openstreetmap.org' };
  const isComplete = url.startsWith('https://') && ['{z}', '{x}', '{y}'].every((part) => url.includes(part));
  const origin = isComplete && URL.canParse(url) ? new URL(url).origin : null;
  // {s} for several servers would need a wider permission for pictures, and no current provider needs it.
  if (!origin || /[{}\s;,'"]|%7B/i.test(origin)) throw new Error('VITE_TILE_URL must look like https://tiles.example.com/{z}/{x}/{y}.png, without {s}');
  const credit = env.VITE_TILE_CREDIT?.trim();
  return { url, origin, attribution: [credit && `&copy; ${escape(credit)}`, OSM.attribution].filter(Boolean).join(' ') };
}
