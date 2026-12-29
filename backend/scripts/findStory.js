// Finds a story in which every moment really happens: a green light for the
// ambulance, a traffic jam, a new route, a conflict with a second ambulance
// and the arrival. The planned waiting spots must also help its critical patient.
// Run it again if the engine's rules change: npm run find:story
//
// So the story is arranged, and the demo says so next to the average of all test
// patients. It takes the first match and does not look for a large saving.

import { readFile, writeFile } from 'node:fs/promises';
import { chooseAmbulance } from '../src/core/dispatch.js';
import { DEFAULT_CORRIDOR } from '../src/core/engine.js';
import { createRng } from '../src/core/rng.js';
import { astar } from '../src/core/routing/search.js';
import { buildSeedData } from '../src/core/seedData.js';
import { cityFromSeed, compareStory, createStory, FIRST, SECOND, stepStory } from '../src/core/story.js';
import { travelTimesNow } from '../src/core/traffic/travelTimes.js';
import { loadGraphWithPredictions, readDataFile } from '../src/loadGraph.js';

const SEARCH_SEED = 60;
const ATTEMPTS = 400;
const JAM = { radiusMeters: 150, multiplier: 6, durationSeconds: 900 };
const LONGEST_TRIP = 720;
const GAP = 4; // seconds between two moments, so that each can be explained
const LOOK_AHEAD = DEFAULT_CORRIDOR.thresholdSeconds;
const SECOND_CALLS = 400; // places and times to consider for the second patient

const graph = await loadGraphWithPredictions();
const city = cityFromSeed(buildSeedData(graph, (await readDataFile('hospitals.json')).hospitals, 42));
// The spots of the placement experiment, so the story and the average belong together.
const study = JSON.parse(await readFile(new URL('../../docs/placement.json', import.meta.url)));
const plannedSpots = study.plannedSpots.map(({ nodeId }) => nodeId);
const rng = createRng(SEARCH_SEED);
const nodeIds = [...graph.nodes.keys()];

/** Plays on from a moment until check(events, world) returns something or time runs out. */
function playUntil(story, check, limit = LONGEST_TRIP) {
  while (story.world.simTime < limit) {
    const step = stepStory(graph, story);
    story = step.story;
    const found = check(step.events, story.world);
    if (found) return { story, found };
  }
  return null;
}
const tripOf = (events, id) => events.find(({ emergency }) => emergency?.id === id)?.emergency;

/** When the first ambulance holds each junction from now on: [{ junctionId, phase, from, to }]. */
function heldJunctions(story) {
  const held = new Map();
  playUntil(story, (events, world) => {
    const { route } = world.ambulances.find(({ emergencyId }) => emergencyId === FIRST) ?? {};
    for (const edgeId of route?.edgeIds.slice(route.edgeIndex) ?? []) {
      const entry = graph.junctions.entries.get(edgeId);
      const signal = entry && world.signals.find(({ junctionId }) => junctionId === entry.junctionId);
      if (!signal?.corridorFor) continue;
      const known = held.get(edgeId) ?? { ...entry, from: world.simTime };
      held.set(edgeId, { ...known, to: world.simTime });
    }
    return tripOf(events, FIRST)?.status === 'COMPLETED';
  });
  return [...held.values()];
}

/** A quick estimate first: do the two trips need different greens at the same time? */
function mayConflict(held, world, at, nodeId) {
  const cost = travelTimesNow(graph, world);
  const ambulance = chooseAmbulance(graph, world.ambulances, nodeId, cost);
  const path = ambulance && astar(graph, ambulance.nodeId, nodeId, cost);
  let time = at;
  return path?.edgeIds.slice(0, -1).some((edgeId) => {
    time += cost(graph.edges.get(edgeId));
    const entry = graph.junctions.entries.get(edgeId);
    return entry && held.some(({ junctionId, phase, from, to }) => (
      junctionId === entry.junctionId && phase !== entry.phase && time - LOOK_AHEAD < to && time > from
    ));
  });
}

function findSecondCall(script, story) {
  const now = story.world.simTime;
  const held = heldJunctions(story);
  if (held.length === 0) return null;
  for (let i = 0; i < SECOND_CALLS; i++) {
    const at = Math.ceil(now) + GAP + rng.int(0, 300);
    const nodeId = rng.pick(nodeIds);
    if (!mayConflict(held, story.world, at, nodeId)) continue;
    // Then the engine decides.
    const second = { at, emergency: { id: SECOND, type: 'accident', severity: 3, nodeId } };
    let decidedAt = null;
    const arrived = playUntil({ ...story, script: [...script, second] }, (events, world) => {
      if (events.some(({ type }) => type === 'SIGNAL_DECISION')) decidedAt ??= world.simTime;
      return tripOf(events, FIRST)?.status === 'COMPLETED';
    });
    if (!arrived || !decidedAt) continue;
    if (decidedAt >= at + GAP && arrived.story.world.simTime >= decidedAt + GAP) return second;
  }
  return null;
}

/** Adds a jam on the road ahead right now, then looks for a second call. */
function continueStory(first, story) {
  const { world } = story;
  const { edgeIds, edgeIndex } = world.ambulances.find(({ emergencyId }) => emergencyId === FIRST).route;
  const ahead = edgeIds.slice(edgeIndex);
  for (const share of [0.4, 0.6, 0.8]) {
    const node = graph.nodes.get(graph.edges.get(ahead[Math.floor(ahead.length * share)]).to);
    const position = [node.lat, node.lon].map((value) => Number(value.toFixed(5)));
    const jam = { at: Math.ceil(world.simTime) + GAP, congestion: { id: 'story-jam', position, ...JAM } };
    const rerouted = playUntil({ ...story, script: [first, jam] }, (events) => tripOf(events, FIRST)?.reroutes.length > 0, jam.at + 30);
    if (!rerouted) continue;
    const second = findSecondCall([first, jam], rerouted.story);
    if (second) return [first, jam, second];
  }
  return null;
}

function tryStory() {
  const first = { at: 2, emergency: { id: FIRST, type: 'cardiac', severity: 1, nodeId: rng.pick(nodeIds) } };
  let before = [];
  /** True when a light turns green because this ambulance asked for it. */
  const turnsGreen = (events, { signals }) => {
    const turned = signals.some((signal, i) => signal.corridorFor && signal.state === 'GREEN' && before[i]?.state === 'ALL_RED');
    before = signals;
    return turned;
  };
  const green = playUntil(createStory(graph, city, [first]), turnsGreen, 200);
  if (!green) return null;
  const { status } = green.story.world.ambulances.find(({ emergencyId }) => emergencyId === FIRST);
  return status === 'TO_PATIENT' ? continueStory(first, green.story) : null;
}

let script = null;
let attempt = 0;
while (!script && attempt < ATTEMPTS) {
  attempt += 1;
  script = tryStory();
  if (!script) continue;
  const { corridor, planned } = compareStory(graph, city, { script, plannedSpots });
  if (planned[FIRST].totalSeconds >= corridor[FIRST].totalSeconds) script = null;
}
if (!script) {
  console.error(`No story found in ${ATTEMPTS} attempts`);
  process.exit(1);
}
await writeFile(new URL('../data/story.json', import.meta.url), `${JSON.stringify({ note: 'Made by "npm run find:story". A simulated scenario.', searchSeed: SEARCH_SEED, plannedSpots, script }, null, 1)}\n`);
console.log(`Found on attempt ${attempt}. Saved data/story.json`);
console.log(compareStory(graph, city, { script, plannedSpots }));
