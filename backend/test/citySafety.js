// Safety on the real map, with many random emergencies and traffic jams.
// Used by two test files, so that they can run at the same time.

import assert from 'node:assert/strict';
import { addCongestion, createEmergency, createWorld, tick, updateCorridor } from '../src/core/engine.js';
import { createRng } from '../src/core/rng.js';
import { buildSeedData } from '../src/core/seedData.js';
import { MIN_GREEN_SECONDS } from '../src/core/signals/controller.js';
import { junctionOccupiedBy } from '../src/core/signals/corridor.js';
import { loadGraph, readDataFile } from '../src/loadGraph.js';

const city = await loadGraph();
const seed = buildSeedData(city, (await readDataFile('hospitals.json')).hospitals, 42);

export function stressTest({ randomSeed, corridorEnabled }) {
  const rng = createRng(randomSeed);
  const places = [...city.nodes.keys()];
  let world = createWorld(city, {
    ambulances: seed.ambulances.map(({ code, homeNodeId }) => ({ id: code, code, nodeId: homeNodeId })),
    hospitals: seed.hospitals.map((h) => ({ ...h, id: h.name, totalBeds: 50, freeBeds: 50 })),
    signals: seed.signals,
  });
  world = updateCorridor(world, { enabled: corridorEnabled });
  const enteredOn = new Map(); // ambulance id -> { junctionId, phase }
  let decisions = 0;
  let created = 0;
  let reroutes = 0;

  for (let i = 0; i < 40_000 && (created < 25 || world.emergencies.length > 0); i++) {
    if (created < 25 && i % 300 === 0) {
      world = createEmergency(city, world, {
        id: `e${created++}`, nodeId: rng.pick(places), severity: rng.int(1, 3), type: rng.pick(['cardiac', 'accident', 'other']),
      }).world;
      const node = city.nodes.get(rng.pick(places));
      world = addCongestion(city, world, {
        id: `c${i}`, position: [node.lat, node.lon], radiusMeters: 250, multiplier: 6, durationSeconds: 120,
      }).world;
    }
    const before = world;
    const result = tick(city, world);
    world = result.world;
    reroutes += result.events.filter((e) => e.emergency?.status === 'COMPLETED' && e.emergency.reroutes.length > 0).length;
    decisions += result.events.filter((e) => e.type === 'SIGNAL_DECISION').length;

    world.signals.forEach((signal, k) => {
      const old = before.signals[k];
      const allowed = { GREEN: ['GREEN', 'YELLOW'], YELLOW: ['YELLOW', 'ALL_RED'], ALL_RED: ['ALL_RED', 'GREEN'] };
      assert.ok(allowed[old.state].includes(signal.state), `${old.state} -> ${signal.state}`);
      if (signal.phase !== old.phase) assert.equal(old.state, 'ALL_RED');
      if (old.state === 'GREEN' && signal.state === 'YELLOW') {
        const seconds = (old.ticks + 1) / 10;
        assert.ok(seconds >= MIN_GREEN_SECONDS, `green for only ${seconds} s`);
        if (seconds >= old.timings.green[old.phase]) return;
        const { emergencyId } = before.ambulances.find(({ id }) => id === signal.corridorFor) ?? {};
        assert.equal(before.emergencies.find(({ id }) => id === emergencyId)?.severity, 1, 'a green was cut short without a critical patient');
      }
    });

    const signalOf = new Map(world.signals.map((s) => [s.junctionId, s]));
    world.ambulances.forEach((ambulance, k) => {
      const old = before.ambulances[k];
      if (!ambulance.route || !junctionOccupiedBy(city, ambulance.route)) enteredOn.delete(ambulance.id);
      if (!ambulance.route || !old.route) return;
      // A reroute replaces the list of roads but keeps the one being driven.
      const oldEdge = old.route.edgeIds[old.route.edgeIndex];
      const first = ambulance.route.edgeIds.lastIndexOf(oldEdge, ambulance.route.edgeIndex);
      if (ambulance.route.edgeIds.length > 0 && old.status === ambulance.status) assert.ok(first >= 0, 'the route jumped');
      for (let e = first; e >= 0 && e < ambulance.route.edgeIndex; e++) {
        const entry = city.junctions.entries.get(ambulance.route.edgeIds[e]);
        if (!entry) continue;
        const signal = signalOf.get(entry.junctionId);
        assert.ok(signal.state === 'GREEN' && signal.phase === entry.phase, 'entered without green');
        enteredOn.set(ambulance.id, entry);
      }
    });
    for (const { junctionId, phase } of enteredOn.values()) {
      const signal = signalOf.get(junctionId);
      assert.ok(signal.state === 'GREEN' && signal.phase === phase, 'signal changed with an ambulance inside');
    }
  }
  assert.equal(created, 25);
  assert.equal(world.emergencies.length, 0, 'every trip finishes, so nothing is stuck');
  return { decisions, reroutes };
}
