// Private and closed roads, and turns that are forbidden. A route may never use them, and every search has to agree about it.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assignmentOptions } from '../src/core/assignment.js';
import { chooseAmbulance } from '../src/core/dispatch.js';
import { createEmergency, createWorld, moveByGps, tick } from '../src/core/engine.js';
import { secondsRemaining } from '../src/core/movement.js';
import { createRng } from '../src/core/rng.js';
import { chooseRoute, routeOptions } from '../src/core/routing/alternatives.js';
import { buildGraph } from '../src/core/routing/buildGraph.js';
import { createGraph, findNearestNode } from '../src/core/routing/graph.js';
import { findBetterRoute } from '../src/core/routing/reroute.js';
import { astar, dijkstra, freeFlowSeconds, secondsFrom, secondsTo } from '../src/core/routing/search.js';
import { travelTimesNow } from '../src/core/traffic/travelTimes.js';

const near = (a, b, what = '') => assert.ok(Math.abs(a - b) < 1e-6, `${what} ${a} is not ${b}`);
const BOX = { south: 0, west: 0, north: 1, east: 1 };
const node = (id, lat, lon, tags) => ({ type: 'node', id, lat, lon, ...(tags && { tags }) });
const way = (id, nodes, tags = {}) => ({ type: 'way', id, nodes, tags: { highway: 'residential', ...tags } });
const rule = (kind, from, via, to, tags = {}) => ({
  type: 'relation', id: 1, tags: { type: 'restriction', restriction: kind, ...tags },
  members: [{ type: 'way', ref: from, role: 'from' }, ...[via].flat().map((ref) => (typeof ref === 'number' ? { type: 'node', ref, role: 'via' } : ref)), { type: 'way', ref: to, role: 'to' }],
});
const placesOf = (graph, path) => path && [graph.edges.get(path.edgeIds[0]).from, ...path.edgeIds.map((id) => graph.edges.get(id).to)].map(Number);
const drive = (graph, from, to, ...more) => placesOf(graph, astar(graph, String(from), String(to), ...more));
const waysOf = (data) => new Set(data.edges.map(({ id }) => Number(id.split('-')[0])));

// 1 - 2 - 3 is a straight street. 2 - 4 is a shortcut to 4, and 2 - 3 - 4 the longer way.
//     4
//     |  \
// 1 - 2 - 3
const TRIANGLE = [node(1, 0.5, 0.5), node(2, 0.5, 0.501), node(3, 0.5, 0.502), node(4, 0.501, 0.501), way(10, [1, 2]), way(11, [2, 3]), way(13, [3, 4])];
const triangle = (...more) => buildGraph([...TRIANGLE, ...more], BOX);

test('a road that is closed to motor vehicles is never on the map, and the more specific tag decides', () => {
  const has = (tags) => waysOf(triangle(way(12, [2, 4], tags))).has(12);
  for (const tags of [{ access: 'no' }, { vehicle: 'no' }, { motor_vehicle: 'no' }, { access: 'yes', motor_vehicle: 'no' }, { vehicle: 'yes', motor_vehicle: 'no' }]) assert.equal(has(tags), false, JSON.stringify(tags));
  for (const tags of [
    {}, { access: 'yes' }, { access: 'no', motor_vehicle: 'yes' }, { access: 'no', vehicle: 'permissive' }, { access: 'no', emergency: 'yes' }, { motor_vehicle: 'no', emergency: 'designated' }, { access: 'unknown' }, { emergency: 'landing_site' },
  ]) assert.equal(has(tags), true, JSON.stringify(tags));
  const isPrivate = (tags) => Boolean(triangle(way(12, [2, 4], tags)).edges.find(({ id }) => id.startsWith('12-')).private);
  for (const tags of [{ access: 'private' }, { access: 'yes', vehicle: 'private' }, { access: 'destination' }]) assert.equal(isPrivate(tags), true, JSON.stringify(tags));
  for (const tags of [{ access: 'private', motor_vehicle: 'yes' }, { access: 'private', emergency: 'yes' }, { access: 'yes' }]) assert.equal(isPrivate(tags), false, JSON.stringify(tags));
});

test('a private road is no shortcut, but a place on it can be reached and left, with the true time', () => {
  // 2 - 5 - 4 goes through a campus, and 5 - 6 is a hospital inside it.
  const campus = [node(5, 0.5005, 0.501), node(6, 0.5005, 0.5005), way(12, [2, 5, 4], { access: 'private' }), way(14, [5, 6], { access: 'private' })];
  const graph = createGraph(triangle(...campus));
  assert.deepEqual(drive(graph, 1, 4), [1, 2, 3, 4], 'around the campus');
  assert.deepEqual(drive(graph, 1, 6), [1, 2, 5, 6], 'to the hospital in it');
  assert.deepEqual(drive(graph, 6, 1), [6, 5, 2, 1], 'and back');
  assert.deepEqual(drive(graph, 6, 4), [6, 5, 4], 'out at the other gate');
  const path = astar(graph, '1', '6');
  near(path.seconds, path.edgeIds.reduce((sum, id) => sum + freeFlowSeconds(graph.edges.get(id)), 0), 'nothing is added to the time');
  near(path.meters, path.edgeIds.reduce((sum, id) => sum + graph.edges.get(id).length, 0));
  // A ring of public streets that only a campus connects is not reachable, so it is not on the map.
  const island = buildGraph([...TRIANGLE, node(7, 0.51, 0.51), node(8, 0.51, 0.511), way(15, [7, 8]), way(16, [4, 7], { access: 'private' })], BOX);
  assert.equal(waysOf(island).has(15), false);
  assert.equal(waysOf(island).has(16), true, 'the private road itself can be a destination');
});

test('every kind of turn rule is obeyed', () => {
  // A crossing 5 with four arms: 1 west, 2 north, 3 east, 4 south. All ends are joined by a long ring.
  const arms = [node(5, 0.5, 0.5), node(1, 0.5, 0.499), node(2, 0.501, 0.5), node(3, 0.5, 0.501), node(4, 0.499, 0.5), way(10, [1, 5]), way(20, [2, 5]), way(30, [3, 5]), way(40, [4, 5])];
  const ring = [way(50, [1, 2]), way(51, [2, 3]), way(52, [3, 4]), way(53, [4, 1])].map((road) => ({ ...road, tags: { highway: 'living_street', maxspeed: '5' } }));
  const routes = (...rules) => {
    const graph = createGraph(buildGraph([...arms, ...ring, ...rules], BOX));
    return Object.fromEntries([['left', 2], ['straight', 3], ['right', 4]].map(([name, to]) => [name, drive(graph, 1, to).join() === `1,5,${to}`]));
  };
  assert.deepEqual(routes(), { left: true, straight: true, right: true });
  assert.deepEqual(routes(rule('no_left_turn', 10, 5, 20)), { left: false, straight: true, right: true });
  assert.deepEqual(routes(rule('no_straight_on', 10, 5, 30)), { left: true, straight: false, right: true });
  assert.deepEqual(routes(rule('no_right_turn', 10, 5, 40)), { left: true, straight: true, right: false });
  assert.deepEqual(routes(rule('only_left_turn', 10, 5, 20)), { left: true, straight: false, right: false });
  assert.deepEqual(routes(rule('only_straight_on', 10, 5, 30)), { left: false, straight: true, right: false });
  assert.deepEqual(routes(rule('only_right_turn', 10, 5, 40)), { left: false, straight: false, right: true });
  assert.deepEqual(routes(rule('only_right_turn', 10, 5, 40), rule('only_straight_on', 10, 5, 30)), { left: false, straight: true, right: true }, 'two "only" rules allow both');
  assert.deepEqual(routes(rule('no_left_turn', 10, 5, 20, { except: 'psv;emergency' })), { left: true, straight: true, right: true });
  // Somebody who comes from the other side may still turn.
  const graph = createGraph(buildGraph([...arms, ...ring, rule('no_left_turn', 10, 5, 20)], BOX));
  assert.deepEqual(drive(graph, 3, 2), [3, 5, 2]);
});

test('a U-turn that is forbidden is not made, also by an ambulance that is driving already', () => {
  const data = (...rules) => createGraph(buildGraph([...TRIANGLE, way(12, [2, 4]), ...rules], BOX));
  const arriving = (graph) => [...graph.edges.values()].find(({ from, to }) => from === '1' && to === '2').id;
  const [free, strict] = [data(), data(rule('no_u_turn', 10, 2, 10))];
  assert.deepEqual(drive(free, 2, 1, undefined, arriving(free)), [2, 1]);
  assert.notDeepEqual(drive(strict, 2, 1, undefined, arriving(strict)), [2, 1]);
  assert.deepEqual(drive(strict, 2, 1), [2, 1], 'after a stop it may start in any direction');
});

test('a way that goes through the crossing: only the turn that the rule names is forbidden', () => {
  // Way 10 runs from 1 over 5 to 3 in one piece, so the rule does not say from which side.
  const elements = [
    node(1, 0.5, 0.499), node(5, 0.5, 0.5), node(3, 0.5, 0.501), node(2, 0.501, 0.5), way(10, [1, 5, 3]), way(20, [5, 2]),
    ...[way(50, [1, 2]), way(51, [2, 3])].map((road) => ({ ...road, tags: { highway: 'living_street', maxspeed: '5' } })),
  ];
  const graph = createGraph(buildGraph([...elements, rule('no_left_turn', 10, 5, 20)], BOX));
  assert.notDeepEqual(drive(graph, 1, 2), [1, 5, 2], 'left from the west');
  assert.deepEqual(drive(graph, 3, 2), [3, 5, 2], 'right from the east');
});

test('rules that are not supported are counted and not guessed', () => {
  const four = [way(12, [2, 4])];
  const { turnRules } = triangle(
    ...four, rule('no_left_turn', 10, 2, 12), rule('no_left_turn', 10, { type: 'way', ref: 11, role: 'via' }, 13), rule('no_right_turn', 10, 2, 11, { day_on: 'Monday' }),
    { ...rule(undefined, 10, 2, 11), tags: { type: 'restriction', 'restriction:conditional': 'no_right_turn @ (07:00-10:00)' } }, rule('no_entry', 10, 2, 11), rule('no_left_turn', 999, 2, 12), rule('no_left_turn', 10, 2, 12, { except: 'emergency' }),
  );
  assert.deepEqual(turnRules, { used: 1, exempt: 1, viaWay: 1, timed: 2, other: 1, incomplete: 1, cutOff: 0 });
});

test('a place that turn rules make unreachable is left out of the map, and the rest still works', () => {
  // The only way into 4 is the turn 1 -> 2 -> 4, and from 3 as well. Both are forbidden.
  const elements = [...TRIANGLE.filter(({ id }) => id !== 13), way(12, [2, 4]), rule('no_left_turn', 10, 2, 12), rule('no_right_turn', 11, 2, 12)];
  const data = buildGraph(elements, BOX);
  assert.equal(waysOf(data).has(12), false);
  assert.ok(data.turnRules.cutOff > 0, 'and it is reported');
  const graph = createGraph(data);
  for (const a of graph.nodes.keys()) for (const b of graph.nodes.keys()) assert.ok(astar(graph, a, b));
});

test('without a route a call waits and says so, and the area goes on', () => {
  const edge = (from, to) => ({ id: `${from}${to}`, from, to, length: 100, speedKmh: 36, roadType: 'primary', name: '', geometry: [[0, from === 'a' ? 0 : 0.001], [0, to === 'a' ? 0 : 0.001]] });
  const graph = createGraph({ nodes: [{ id: 'a', lat: 0, lon: 0 }, { id: 'b', lat: 0, lon: 0.001 }, { id: 'c', lat: 0.001, lon: 0.001 }], edges: [edge('a', 'b'), edge('b', 'a')], bannedTurns: [['ab', 'ba']] });
  let world = createWorld(graph, { ambulances: [{ id: 'x', code: 'AMB-1', nodeId: 'a' }], hospitals: [{ id: 'h', name: 'H', nodeId: 'a', specialties: ['general'], totalBeds: 1, freeBeds: 1 }] });
  ({ world } = createEmergency(graph, world, { id: 'e', type: 'other', severity: 1, nodeId: 'c' }));
  for (let i = 0; i < 20; i++) ({ world } = tick(graph, world));
  assert.deepEqual([world.emergencies[0].status, world.emergencies[0].noRoute, world.ambulances[0].emergencyId], ['WAITING', true, null]);
});

/** A town of two-way streets with many rules and some private blocks, always the same for the same seed. */
function town(seed, size = 9, { rules = true } = {}) {
  const rng = createRng(seed);
  const id = (row, column) => 1 + row * 100 + column;
  const elements = [];
  const arms = new Map();
  const add = (number, a, b, tags) => {
    elements.push(way(number, [a, b], tags));
    for (const place of [a, b]) arms.set(place, [...(arms.get(place) ?? []), number]);
  };
  let next = 1000;
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      elements.push(node(id(row, column), 0.4 + row * 0.002, 0.4 + column * 0.002 + rng.next() * 0.0005));
      const tags = () => ({ maxspeed: String(rng.int(2, 6) * 10), ...(rules && rng.next() < 0.12 && { access: 'private' }), ...(rng.next() < 0.1 && { oneway: 'yes' }) });
      if (row > 0) add(next++, id(row - 1, column), id(row, column), tags());
      if (column > 0) add(next++, id(row, column - 1), id(row, column), tags());
    }
  }
  if (rules) for (const [place, roads] of arms) if (rng.next() < 0.6) elements.push(rule(rng.next() < 0.25 ? 'only_straight_on' : rng.next() < 0.3 ? 'no_u_turn' : 'no_left_turn', rng.pick(roads), place, rng.pick(roads)));
  return buildGraph(elements, BOX);
}

/** The plain definition, without any cleverness: the cheapest walk over (road, part of the drive), by repeated improvement. */
function slowSeconds(data, graph, from, to, arrivedBy = null) {
  const banned = new Set(data.bannedTurns.map((pair) => pair.join('>')));
  const edges = [...graph.edges.values()];
  const isInside = (place) => edges.every((edge) => edge.private || (edge.from !== place && edge.to !== place));
  if (from === to) return 0;
  const best = new Map(); // "road part": part 0 before the first public road, 1 on public ones, 2 on the private ones of the goal
  const parts = (edge, before) => (edge.private ? (before === 0 ? [0] : []).concat(before < 2 || before === 2 ? [2] : []) : before < 2 ? [1] : []);
  const queue = [];
  const reach = (edge, part, seconds) => { const key = `${edge.id} ${part}`; if (seconds < (best.get(key) ?? Infinity) - 1e-12) { best.set(key, seconds); queue.push([edge, part, seconds]); } };
  const startPart = arrivedBy ? (graph.edges.get(arrivedBy).private ? 0 : 1) : isInside(from) ? 0 : 1;
  for (const edge of graph.outgoing.get(from)) if (!arrivedBy || !banned.has(`${arrivedBy}>${edge.id}`)) for (const part of parts(edge, startPart)) reach(edge, part, freeFlowSeconds(edge));
  while (queue.length > 0) {
    const [edge, part, seconds] = queue.shift();
    if (seconds > best.get(`${edge.id} ${part}`)) continue;
    for (const after of graph.outgoing.get(edge.to)) if (!banned.has(`${edge.id}>${after.id}`)) for (const then of parts(after, part)) reach(after, then, seconds + freeFlowSeconds(after));
  }
  let least = Infinity;
  for (const edge of edges) if (edge.to === to) for (const part of [0, 1, 2]) if (part !== 2 || isInside(to)) least = Math.min(least, best.get(`${edge.id} ${part}`) ?? Infinity);
  return least;
}

test('in towns with many rules all searches agree with the plain definition', () => {
  let changed = 0;
  for (const seed of [1, 2, 3, 4]) {
    const data = town(seed);
    const graph = createGraph(data);
    assert.ok(data.bannedTurns.length > 20 && data.edges.some((edge) => edge.private) && graph.nodes.size > 40, `town ${seed}`);
    const rng = createRng(seed + 50);
    const places = [...graph.nodes.keys()];
    const plain = createGraph({ ...data, bannedTurns: [], edges: data.edges.map(({ private: _, ...edge }) => edge) });
    for (let i = 0; i < 60; i++) {
      const [from, to] = [rng.pick(places), rng.pick(places)];
      const arrivedBy = i % 2 ? rng.pick(graph.incoming.get(from)).id : undefined;
      const wanted = slowSeconds(data, graph, from, to, arrivedBy);
      assert.ok(Number.isFinite(wanted), `town ${seed}: everything that is on the map can be reached`);
      const path = astar(graph, from, to, freeFlowSeconds, arrivedBy);
      near(path.seconds, wanted, 'A*');
      near(path.seconds, path.edgeIds.reduce((sum, id) => sum + freeFlowSeconds(graph.edges.get(id)), 0), 'the drawn route');
      near(dijkstra(graph, from, to, freeFlowSeconds, arrivedBy).seconds, wanted, 'Dijkstra');
      near(secondsTo(graph, to).get(from, arrivedBy), wanted, 'backwards');
      near(secondsFrom(graph, from, freeFlowSeconds, arrivedBy).get(to), wanted, 'forwards');
      let at = from;
      for (const id of path.edgeIds) { assert.equal(graph.edges.get(id).from, at); at = graph.edges.get(id).to; }
      assert.equal(at, to);
      if (Math.abs(astar(plain, from, to).seconds - wanted) > 1e-6) changed += 1;
    }
  }
  assert.ok(changed > 30, 'the rules made a difference');
});

test('a map without rules gives the same routes as the plain search, road by road', () => {
  const data = town(7, 9, { rules: false });
  assert.deepEqual([data.bannedTurns, data.edges.some((edge) => edge.private)], [[], false]);
  const plain = createGraph(data);
  assert.equal(plain.rules, null, 'so the search from before is used');
  // One rule in a corner switches to the other search. Routes elsewhere have to stay the same.
  const [edge] = data.edges;
  const back = data.edges.find(({ from, to }) => from === edge.to && to === edge.from) ?? edge;
  const withRule = createGraph({ ...data, bannedTurns: [[edge.id, back.id]] });
  assert.ok(withRule.rules);
  const rng = createRng(9);
  const places = [...plain.nodes.keys()];
  for (let i = 0; i < 100; i++) {
    const [from, to] = [rng.pick(places), rng.pick(places)];
    assert.deepEqual(astar(withRule, from, to).edgeIds, astar(plain, from, to).edgeIds);
  }
});

const isLegal = (data, graph, edgeIds) => {
  const banned = new Set(data.bannedTurns.map((pair) => pair.join('>')));
  return edgeIds.every((id, i) => i === 0 || (graph.edges.get(edgeIds[i - 1]).to === graph.edges.get(id).from && !banned.has(`${edgeIds[i - 1]}>${id}`)));
};

test('dispatch times, the drawn route, rerouting and other routes obey the rules on a whole trip', () => {
  let others = 0;
  let moving = 0;
  for (const seed of [11, 12, 13, 14, 15]) {
    const data = town(seed, 10);
    const graph = createGraph(data);
    const rng = createRng(seed);
    const places = [...graph.nodes.keys()];
    let world = createWorld(graph, {
      ambulances: [1, 2, 3].map((i) => ({ id: `a${i}`, code: `AMB-${i}`, nodeId: rng.pick(places) })),
      hospitals: [{ id: 'h', name: 'H', nodeId: rng.pick(places), specialties: ['general'], totalBeds: 50, freeBeds: 50 }],
    });
    for (let n = 0; n < 4; n++) {
      ({ world } = createEmergency(graph, world, { id: `c${n}`, type: 'other', severity: 1 + (n % 3), nodeId: rng.pick(places) }));
      for (let i = 0; i < 300; i++) {
        ({ world } = tick(graph, world));
        for (const { route } of world.ambulances) if (route) assert.ok(isLegal(data, graph, route.edgeIds), `town ${seed}`);
      }
      const cost = travelTimesNow(graph, world);
      for (const call of world.emergencies.filter(({ status }) => status === 'TO_PATIENT')) {
        const options = assignmentOptions(graph, world, call.id);
        const own = world.ambulances.find(({ id }) => id === call.ambulanceId);
        const shown = options.find(({ current }) => current).seconds;
        assert.ok(Math.abs(shown - secondsRemaining(graph, own.route, cost)) < 1.1, `the list says ${shown} s`);
        if (own.route.edgeIndex > 0) moving += 1;
        for (const option of routeOptions(graph, world, call.id)) {
          assert.ok(isLegal(data, graph, option.edgeIds), 'another route');
          if (option.via === null) continue;
          others += 1;
          const { world: after } = chooseRoute(graph, world, { emergencyId: call.id, via: option.via, by: 'x' });
          assert.ok(isLegal(data, graph, after.ambulances.find(({ id }) => id === own.id).route.edgeIds));
        }
        const jam = (edge) => cost(edge) * (own.route.edgeIds.slice(own.route.edgeIndex + 1).includes(edge.id) ? 20 : 1);
        const better = findBetterRoute(graph, own.route, jam);
        if (better) assert.ok(isLegal(data, graph, better.route.edgeIds), 'a new route');
      }
    }
  }
  assert.ok(others > 3 && moving > 0, `${others} other routes, ${moving} moving`);
});

test('a phone on the road gets a route that obeys the rules, also in the direction it drives', () => {
  const data = buildGraph([...TRIANGLE, way(12, [2, 4]), rule('no_left_turn', 10, 2, 12)], BOX);
  const graph = createGraph(data);
  let world = createWorld(graph, { ambulances: [{ id: 'x', code: 'AMB-1', nodeId: '1', duty: 'ON', mode: 'GPS' }], hospitals: [{ id: 'h', name: 'H', nodeId: '1', specialties: ['general'], totalBeds: 1, freeBeds: 1 }] });
  ({ world } = moveByGps(graph, world, 'x', [0.5, 0.5002]));
  ({ world } = createEmergency(graph, world, { id: 'e', type: 'other', severity: 1, nodeId: '4' }));
  for (let i = 0; i < 5; i++) ({ world } = tick(graph, world));
  const { route } = world.ambulances[0];
  assert.ok(route && isLegal(data, graph, route.edgeIds), 'legal');
  assert.equal(chooseAmbulance(graph, world.ambulances.map((item) => ({ ...item, status: 'AVAILABLE', emergencyId: null })), '4', travelTimesNow(graph, world)).id, 'x');
  assert.equal(findNearestNode(graph, [0.501, 0.501]).node.id, '4');
});

test('two points at the same place, as in real data, do not spoil the whole map', () => {
  const graph = createGraph(buildGraph([...TRIANGLE, node(9, 0.501, 0.501), node(8, 0.502, 0.501), way(12, [4, 9]), way(14, [9, 8]), way(15, [9, 3])], BOX));
  const path = astar(graph, '1', '8');
  assert.ok(path.seconds > 0 && Number.isFinite(path.seconds));
  let world = createWorld(graph, { ambulances: [{ id: 'x', code: 'AMB-1', nodeId: '4' }], hospitals: [{ id: 'h', name: 'H', nodeId: '1', specialties: ['general'], totalBeds: 1, freeBeds: 1 }] });
  ({ world } = createEmergency(graph, world, { id: 'e', type: 'other', severity: 1, nodeId: '8' }));
  for (let i = 0; i < 300; i++) ({ world } = tick(graph, world));
  assert.equal(world.emergencies[0].status, 'ON_SCENE');
  assert.ok(world.ambulances[0].position.every(Number.isFinite));
});
