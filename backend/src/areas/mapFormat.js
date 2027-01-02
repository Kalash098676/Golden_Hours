/**
 * The version of the road maps that this program builds. A map with a lower number, or without one, is built again in
 * the background, see buildQueue.js. Raise it whenever a map would get other roads or other rules.
 *   1: cut at the service area, without turn rules and access tags (no number was saved then)
 *   2: a margin around the area, forbidden turns, private and closed roads
 */
export const MAP_FORMAT = 2;
