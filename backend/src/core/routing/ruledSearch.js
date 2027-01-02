// The searches for maps with forbidden turns or private roads. There it matters on which road somebody arrives at a
// crossing, so these searches go from road to road. They use numbers and typed arrays, because there are two to three
// times as many roads as crossings. Maps without such rules use the simpler search in search.js.
//
// A drive has up to three parts: private roads around its start, public roads, private roads around its goal. So a
// private road exists twice: as "road" in the first part, and as "road + count" in the last one. From the last part
// nothing leads back to a public road, which is why a private road is never a shortcut.

import { distanceMeters } from '../geo.js';

/**
 * @param {object} graph  { nodes, edges, outgoing, incoming }
 * @param {[string, string][]} bannedTurns  pairs of edge ids
 * @returns {object | null}  null: this map has no rules
 */
export function createRules({ nodes, edges, outgoing, incoming }, bannedTurns = []) {
  const roads = [...edges.values()];
  if (bannedTurns.length === 0 && !roads.some((edge) => edge.private)) return null;
  const roadIndex = new Map(roads.map(({ id }, i) => [id, i]));
  const placeIds = [...nodes.keys()];
  const placeIndex = new Map(placeIds.map((id, i) => [id, i]));
  const listsOf = (byNode) => {
    const starts = new Int32Array(placeIds.length + 1);
    const list = new Int32Array(roads.length);
    let at = 0;
    placeIds.forEach((id, i) => {
      for (const { id: edgeId } of byNode.get(id)) list[at++] = roadIndex.get(edgeId);
      starts[i + 1] = at;
    });
    return { starts, list };
  };
  const isPrivate = Uint8Array.from(roads, (edge) => (edge.private ? 1 : 0));
  const banned = new Map();
  for (const [from, to] of bannedTurns) {
    const [a, b] = [roadIndex.get(from), roadIndex.get(to)];
    if (a === undefined || b === undefined) continue;
    if (!banned.has(a)) banned.set(a, new Set());
    banned.get(a).add(b);
  }
  return {
    roads, count: roads.length, roadIndex, placeIds, placeIndex, isPrivate, banned,
    from: Int32Array.from(roads, (edge) => placeIndex.get(edge.from)), to: Int32Array.from(roads, (edge) => placeIndex.get(edge.to)),
    out: listsOf(outgoing), into: listsOf(incoming),
    // No public road touches this place, so only private ones lead there.
    isInside: Uint8Array.from(placeIds, (id) => ([...outgoing.get(id), ...incoming.get(id)].every((edge) => edge.private) ? 1 : 0)),
  };
}

/** The smallest key leaves first. Equal keys leave in the order they arrived, so runs are repeatable. */
class Queue {
  #keys = [];
  #orders = [];
  #values = [];
  #next = 0;

  get size() { return this.#keys.length; }

  push(value, key) {
    const [keys, orders, values] = [this.#keys, this.#orders, this.#values];
    const order = this.#next++;
    let i = keys.length;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (keys[parent] <= key) break; // the parent came earlier, so it also wins if they are equal
      keys[i] = keys[parent]; orders[i] = orders[parent]; values[i] = values[parent];
      i = parent;
    }
    keys[i] = key; orders[i] = order; values[i] = value;
  }

  pop() {
    const [keys, orders, values] = [this.#keys, this.#orders, this.#values];
    const top = values[0];
    const [key, order, value] = [keys.pop(), orders.pop(), values.pop()];
    const size = keys.length;
    if (size === 0) return top;
    let i = 0;
    for (;;) {
      let child = 2 * i + 1;
      if (child >= size) break;
      if (child + 1 < size && (keys[child + 1] < keys[child] || (keys[child + 1] === keys[child] && orders[child + 1] < orders[child]))) child += 1;
      if (keys[child] > key || (keys[child] === key && orders[child] > order)) break;
      keys[i] = keys[child]; orders[i] = orders[child]; values[i] = values[child];
      i = child;
    }
    keys[i] = key; orders[i] = order; values[i] = value;
    return top;
  }
}

/** What follows after a state if this road comes next. -1: not allowed. */
function follow({ count, isPrivate, banned }, state, road) {
  const isLast = state >= count;
  const last = isLast ? state - count : state;
  if (banned.get(last)?.has(road)) return -1;
  if (isPrivate[road]) return isLast || !isPrivate[last] ? road + count : road;
  return isLast ? -1 : road;
}

/** The first road of a drive. */
const begin = ({ count, isPrivate, isInside }, place, road) => (isPrivate[road] && !isInside[place] ? road + count : road);

/** The drive may end here. The last private part has to lead to a place inside. */
const mayEnd = ({ count, isInside }, state, goal) => state < count || isInside[goal] === 1;

/** Each road is asked only once in a search. */
function costsOf(rules, cost) {
  const known = new Float64Array(rules.count).fill(-1);
  return (road) => (known[road] < 0 ? (known[road] = cost(rules.roads[road])) : known[road]);
}

/** Calls `visit(state)` for each way to start: after the road that somebody is on, or in any direction. */
function starts(rules, place, arrivedBy, visit) {
  const { out: { starts: at, list } } = rules;
  const last = arrivedBy === undefined ? null : rules.roadIndex.get(arrivedBy);
  for (let i = at[place]; i < at[place + 1]; i++) {
    const state = last === null ? begin(rules, place, list[i]) : follow(rules, last, list[i]);
    if (state >= 0) visit(state, list[i]);
  }
}

/**
 * The fastest drive, see astar() in search.js for the hint.
 * @param {string} [options.arrivedBy]  the road that the vehicle is still on. Not every turn is possible after it
 * @param {string} [options.onto]  the drive has to end with this road. goalId is then its end
 */
export function ruledSearch(graph, startId, goalId, cost, { withHint, arrivedBy, onto }) {
  const { rules } = graph;
  const { count, roads, to, out, placeIndex, placeIds, isInside } = rules;
  const [start, goal] = [placeIndex.get(startId), placeIndex.get(goalId)];
  if (start === goal && onto === undefined) return { edgeIds: [], meters: 0, seconds: 0, nodesVisited: 1 };
  const secondsOn = costsOf(rules, cost);
  const goalNode = graph.nodes.get(goalId);
  const hints = new Float64Array(placeIds.length).fill(withHint ? -1 : 0);
  const hint = (place) => {
    if (hints[place] < 0) {
      const { lat, lon } = graph.nodes.get(placeIds[place]);
      hints[place] = distanceMeters([lat, lon], [goalNode.lat, goalNode.lon]) / graph.maxSpeedMps;
    }
    return hints[place];
  };
  const best = new Float64Array(2 * count).fill(Infinity);
  const before = new Int32Array(2 * count).fill(-1);
  const finished = new Uint8Array(2 * count);
  const seen = new Uint8Array(placeIds.length);
  const target = onto === undefined ? null : rules.roadIndex.get(onto);
  const queue = new Queue();
  let nodesVisited = 1;
  seen[start] = 1;
  const reach = (state, seconds, previous) => {
    if (seconds >= best[state] || (state >= count && !isInside[goal])) return; // no need to enter a campus
    best[state] = seconds;
    before[state] = previous;
    queue.push(state, seconds + hint(to[state % count]));
  };
  starts(rules, start, arrivedBy, (state, road) => reach(state, secondsOn(road), -1));
  while (queue.size > 0) {
    const state = queue.pop();
    if (finished[state]) continue;
    finished[state] = 1;
    const place = to[state % count];
    if (!seen[place]) { seen[place] = 1; nodesVisited += 1; }
    if (target === null ? place === goal && mayEnd(rules, state, goal) : state % count === target) {
      const path = [];
      for (let at = state; at >= 0; at = before[at]) path.push(roads[at % count]);
      path.reverse();
      return { edgeIds: path.map(({ id }) => id), meters: path.reduce((sum, edge) => sum + edge.length, 0), seconds: best[state], nodesVisited };
    }
    for (let i = out.starts[place]; i < out.starts[place + 1]; i++) {
      const next = follow(rules, state, out.list[i]);
      if (next >= 0) reach(next, best[state] + secondsOn(out.list[i]), state);
    }
  }
  return null;
}

/** Seconds from the closest start to every place that can be reached. @returns {Map<string, number>} */
export function ruledSecondsFrom(graph, startIds, cost, arrivedBy) {
  const { rules } = graph;
  const { count, to, out, placeIndex, placeIds } = rules;
  const secondsOn = costsOf(rules, cost);
  const best = new Float64Array(2 * count).fill(Infinity);
  const finished = new Uint8Array(2 * count);
  const places = new Float64Array(placeIds.length).fill(Infinity);
  const queue = new Queue();
  const reach = (state, seconds) => {
    if (seconds >= best[state]) return;
    best[state] = seconds;
    queue.push(state, seconds);
  };
  for (const id of startIds) {
    const start = placeIndex.get(id);
    places[start] = 0;
    starts(rules, start, arrivedBy, (state, road) => reach(state, secondsOn(road)));
  }
  while (queue.size > 0) {
    const state = queue.pop();
    if (finished[state]) continue;
    finished[state] = 1;
    const place = to[state % count];
    if (best[state] < places[place] && mayEnd(rules, state, place)) places[place] = best[state];
    for (let i = out.starts[place]; i < out.starts[place + 1]; i++) {
      const next = follow(rules, state, out.list[i]);
      if (next >= 0) reach(next, best[state] + secondsOn(out.list[i]));
    }
  }
  return new Map(placeIds.flatMap((id, i) => (places[i] < Infinity ? [[id, places[i]]] : [])));
}

/** Like a Map from each place to its seconds, but it also knows the answer for somebody who arrives there on a certain road. */
class SecondsToGoal extends Map {
  #afterRoad;

  constructor(entries, afterRoad) {
    super(entries);
    this.#afterRoad = afterRoad;
  }

  get(id, arrivedBy) {
    return arrivedBy === undefined ? super.get(id) : this.#afterRoad?.(arrivedBy);
  }
}

/** Seconds from every place to one goal, by following the roads backwards. */
export function ruledSecondsTo(graph, goalId, cost) {
  const { rules } = graph;
  const { count, from, isPrivate, into, out, placeIndex, placeIds } = rules;
  const goal = placeIndex.get(goalId);
  const secondsOn = costsOf(rules, cost);
  const best = new Float64Array(2 * count).fill(Infinity); // from the END of each road to the goal
  const finished = new Uint8Array(2 * count);
  const queue = new Queue();
  const reach = (state, seconds) => {
    if (seconds >= best[state]) return;
    best[state] = seconds;
    queue.push(state, seconds);
  };
  for (let i = into.starts[goal]; i < into.starts[goal + 1]; i++) {
    const road = into.list[i];
    reach(road, 0);
    if (isPrivate[road] && mayEnd(rules, road + count, goal)) reach(road + count, 0);
  }
  while (queue.size > 0) {
    const state = queue.pop();
    if (finished[state]) continue;
    finished[state] = 1;
    const road = state % count;
    const seconds = best[state] + secondsOn(road);
    for (let i = into.starts[from[road]]; i < into.starts[from[road] + 1]; i++) {
      const previous = into.list[i];
      if (follow(rules, previous, road) === state) reach(previous, seconds);
      if (isPrivate[previous] && follow(rules, previous + count, road) === state) reach(previous + count, seconds);
    }
  }
  const entries = [];
  for (let place = 0; place < placeIds.length; place++) {
    let least = place === goal ? 0 : Infinity;
    for (let i = out.starts[place]; i < out.starts[place + 1]; i++) least = Math.min(least, secondsOn(out.list[i]) + best[begin(rules, place, out.list[i])]);
    if (least < Infinity) entries.push([placeIds[place], least]);
  }
  return new SecondsToGoal(entries, (arrivedBy) => { const seconds = best[rules.roadIndex.get(arrivedBy)]; return seconds < Infinity ? seconds : undefined; });
}
