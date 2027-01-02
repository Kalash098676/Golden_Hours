// Turns that are forbidden at a crossing. OpenStreetMap has them as relations: from one road, via a crossing, to another.

import { bearingDegrees } from '../geo.js';

// How far the vehicle turns, in degrees: negative is left. Only needed if a rule can mean several turns.
const DIRECTIONS = {
  left_turn: (turn) => turn < -20 && turn > -160,
  right_turn: (turn) => turn > 20 && turn < 160,
  straight_on: (turn) => Math.abs(turn) <= 45,
  u_turn: (turn) => Math.abs(turn) >= 135,
};
const KINDS = new Set([...Object.keys(DIRECTIONS).map((turn) => `no_${turn}`), 'only_left_turn', 'only_right_turn', 'only_straight_on']);
const TIMES = ['day_on', 'day_off', 'hour_on', 'hour_off'];

/** What was found: used rules, those that do not count for an ambulance, and those that are not supported. */
const emptyReport = () => ({ used: 0, exempt: 0, viaWay: 0, timed: 0, other: 0, incomplete: 0, cutOff: 0 });

/** @returns {{ rules: { kind: string, from: number, via: number, to: number }[], report: object }} */
export function readTurnRules(relations) {
  const report = emptyReport();
  const rules = [];
  for (const { tags = {}, members = [] } of relations) {
    if (tags.type !== 'restriction') continue;
    const kind = tags.restriction;
    const one = (role) => { const found = members.filter((member) => member.role === role); return found.length === 1 ? found[0] : null; };
    const [from, via, to] = ['from', 'via', 'to'].map(one);
    if (tags.except?.split(/[;,]/).some((who) => who.trim() === 'emergency')) report.exempt += 1;
    else if (TIMES.some((key) => tags[key]) || (!kind && tags['restriction:conditional'])) report.timed += 1;
    else if (!KINDS.has(kind)) report.other += 1;
    else if (members.some(({ role, type }) => role === 'via' && type === 'way')) report.viaWay += 1;
    else if (from?.type !== 'way' || to?.type !== 'way' || via?.type !== 'node') report.incomplete += 1;
    else rules.push({ kind, from: from.ref, via: via.ref, to: to.ref });
  }
  return { rules, report };
}

/** From -180 to 180. */
function turnOf(from, to) {
  const before = bearingDegrees(from.geometry.at(-2), from.geometry.at(-1));
  const after = bearingDegrees(to.geometry[0], to.geometry[1]);
  return ((after - before + 540) % 360) - 180;
}

/**
 * Turns the rules into pairs of roads that may not follow each other.
 * @param {object[]} edges  { id, from, to, geometry }
 * @param {(edge: object) => number} wayOf  the OpenStreetMap way of an edge
 * @returns {[string, string][]}
 */
export function bannedPairs(rules, report, edges, wayOf) {
  const places = new Map(rules.map(({ via }) => [via, { into: [], out: [] }]));
  for (const edge of edges) {
    places.get(edge.to)?.into.push(edge);
    places.get(edge.from)?.out.push(edge);
  }
  const banned = new Map(); // from id -> Set of to ids
  const only = new Map(); // from id -> { out, allowed }
  const ban = (from, to) => { if (!banned.has(from)) banned.set(from, new Set()); banned.get(from).add(to); };
  for (const { kind, from, via, to } of rules) {
    const { into, out } = places.get(via);
    let pairs = into.filter((edge) => wayOf(edge) === from).flatMap((a) => out.filter((edge) => wayOf(edge) === to).map((b) => [a, b]));
    // A road that goes on behind the crossing gives several pairs. Then the name of the rule says which one.
    if (pairs.length > 1) pairs = pairs.filter(([a, b]) => DIRECTIONS[kind.slice(kind.indexOf('_') + 1)](turnOf(a, b)));
    if (pairs.length === 0) { report.incomplete += 1; continue; } // one of its roads is not on our map
    report.used += 1;
    for (const [a, b] of pairs) {
      if (kind.startsWith('no_')) ban(a.id, b.id);
      else {
        if (!only.has(a.id)) only.set(a.id, { out, allowed: new Set() });
        only.get(a.id).allowed.add(b.id);
      }
    }
  }
  for (const [from, { out, allowed }] of only) for (const { id } of out) if (!allowed.has(id)) ban(from, id);
  return [...banned].flatMap(([from, list]) => [...list].map((to) => [from, to]));
}
