// Finds a story in which every moment really happens: a green light for the
// ambulance, a traffic jam, a new route, a conflict with a second ambulance
// and the arrival. The planned waiting spots must also help its critical patient.
// Run it again if the engine's rules change: npm run find:story
//
// So the story is arranged, and the demo says so next to the average of all test
// patients. It takes the first match and does not look for a large saving. The
// second patient is serious, so that the two ambulances have different priorities.
//
// Attempts run on all cores. Each has its own seed, so the first match is the
// same on every computer.

import { readFile, writeFile } from 'node:fs/promises';
import { isMainThread } from 'node:worker_threads';
import { chooseAmbulance } from '../src/core/dispatch.js';
import { DEFAULT_CORRIDOR } from '../src/core/engine.js';
import { createRng } from '../src/core/rng.js';
import { astar } from '../src/core/routing/search.js';
import { buildSeedData } from '../src/core/seedData.js';
import { cityFromSeed, compareStory, createStory, FIRST, SECOND, stepStory } from '../src/core/story.js';
import { travelTimesNow } from '../src/core/traffic/travelTimes.js';
import { loadGraphWithPredictions, readDataFile } from '../src/loadGraph.js';
import { answerAsWorker, runOnAllCores } from './onAllCores.js';

const SEARCH_SEED = 60;
const ATTEMPTS = 400;
const BATCH = 40;
const JAM = { radiusMeters: 150, multiplier: 6, durationSeconds: 900 };
const LONGEST_TRIP = 720;
const GAP = 4; // seconds between two moments, so that each can be explained
const LOOK_AHEAD = DEFAULT_CORRIDOR.thresholdSeconds;
const SECOND_CALLS = 200; // places to consider for the second patient
const RED_DELAYS = [0, 20, 40, 60, 80]; // the second ambulance may wait at red on its way

const graph = await loadGraphWithPredictions();
const city = cityFromSeed(buildSeedData(graph, (await readDataFile('hospitals.json')).hospitals, 42));
// The spots of the placement experiment, so the story and the average belong together.
const study = JSON.parse(await readFile(new URL('../../docs/placement.json', import.meta.url)));
const plannedSpots = study.plannedSpots.map(({ nodeId }) => nodeId);
let rng; // starts again for each attempt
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

/** When the first ambulance holds each junction from now on: [{ junctionId, phase, from, to }]. Empty if its trip takes too long. */
function heldJunctions(story) {
  const held = new Map();
  const finished = playUntil(story, (events, world) => {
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
  return finished ? [...held.values()] : [];
}

/** Estimated times for a call from this place, so that both trips need different greens at the same moment. */
function conflictTimes(held, world, nodeId) {
  const cost = travelTimesNow(graph, world);
  const ambulance = chooseAmbulance(graph, world.ambulances, nodeId, cost);
  const path = ambulance && astar(graph, ambulance.nodeId, nodeId, cost);
  let drive = 0;
  return (path?.edgeIds.slice(0, -1) ?? []).flatMap((edgeId) => {
    drive += cost(graph.edges.get(edgeId));
    const entry = graph.junctions.entries.get(edgeId);
    return held
      .filter(({ junctionId, phase }) => junctionId === entry?.junctionId && phase !== entry.phase)
      .flatMap(({ from, to }) => RED_DELAYS.map((delay) => Math.round((from + to) / 2 + LOOK_AHEAD / 2 - drive - delay)));
  });
}

function findSecondCall(script, story) {
  const now = story.world.simTime;
  const held = heldJunctions(story);
  if (held.length === 0) return null;
  for (let i = 0; i < SECOND_CALLS; i++) {
    const nodeId = rng.pick(nodeIds);
    for (const at of conflictTimes(held, story.world, nodeId).filter((time) => time >= now + GAP)) {
      // That was only an estimate. Now the engine decides.
      const second = { at, emergency: { id: SECOND, type: 'accident', severity: 2, nodeId } };
      let decidedAt = null;
      const arrived = playUntil({ ...story, script: [...script, second] }, (events, world) => {
        if (events.some(({ type }) => type === 'SIGNAL_DECISION')) decidedAt ??= world.simTime;
        return tripOf(events, FIRST)?.status === 'COMPLETED';
      });
      if (!arrived || !decidedAt) continue;
      if (decidedAt >= at + GAP && arrived.story.world.simTime >= decidedAt + GAP && cardIsTrue([...script, second])) return second;
    }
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
    if (!rerouted || !cardIsTrue([first, jam])) continue;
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

/** What the result card says about the critical patient must be true. */
function cardIsTrue(script) {
  const { normal, corridor, planned } = compareStory(graph, city, { script, plannedSpots });
  if (planned[FIRST].reroutes > 0 || corridor[FIRST].totalSeconds >= normal[FIRST].totalSeconds) return false;
  const gain = corridor[FIRST].totalSeconds - planned[FIRST].totalSeconds;
  const quiet = compareStory(graph, city, { script: script.filter(({ congestion }) => !congestion), plannedSpots });
  return gain > 0 && quiet.corridor[FIRST].totalSeconds - quiet.planned[FIRST].totalSeconds < gain / 2;
}

if (isMainThread) await main();
else {
  answerAsWorker(({ from }) => Array.from({ length: BATCH }, (_, i) => from + i), (attempt) => {
    rng = createRng(SEARCH_SEED * 1000 + attempt);
    return tryStory();
  });
}

async function main() {
  for (let from = 0; from < ATTEMPTS; from += BATCH) {
    const scripts = await runOnAllCores(import.meta.url, { from });
    const index = scripts.findIndex(Boolean);
    console.log(`Attempts ${from + 1} to ${from + BATCH}: ${scripts.filter(Boolean).length} stories`);
    if (index === -1) continue;
    const script = scripts[index];
    await writeFile(new URL('../data/story.json', import.meta.url), `${JSON.stringify({ note: 'Made by "npm run find:story". A simulated scenario.', searchSeed: SEARCH_SEED, plannedSpots, script }, null, 1)}\n`);
    console.log(`Took attempt ${from + index + 1}. Saved data/story.json`);
    console.log(compareStory(graph, city, { script, plannedSpots }));
    return;
  }
  console.error(`No story found in ${ATTEMPTS} attempts`);
  process.exitCode = 1;
}
