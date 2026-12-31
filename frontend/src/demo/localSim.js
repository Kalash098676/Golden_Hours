// The simulation behind the public demo. It uses the server's engine and sends
// the server's messages, so the map and the lists do not know the difference.
// It has no timer of its own: whoever owns it calls step().

import { correctPlace } from '../../../backend/src/core/placeCorrection.js';
import { assignmentOptions, cancelEmergency, reassign } from '../../../backend/src/core/assignment.js';
import { SPECIALTY_FOR_TYPE } from '../../../backend/src/core/dispatch.js';
import { createWorld, repositionAmbulance } from '../../../backend/src/core/engine.js';
import { createPlanner } from '../../../backend/src/core/redeploy.js';
import { chooseRoute } from '../../../backend/src/core/routing/alternatives.js';
import { createGraph } from '../../../backend/src/core/routing/graph.js';
import { buildSeedData } from '../../../backend/src/core/seedData.js';
import { cityFromSeed, compareStory, FIRST, withSpots } from '../../../backend/src/core/story.js';
import { predictionsByEdge } from '../../../backend/src/core/traffic/travelTimes.js';
import { createCoverage, createExpectedCalls } from '../../../backend/src/http/coverageView.js';
import { networkView, routeOptionsView, streetsView, trafficLevels } from '../../../backend/src/http/cityView.js';
import { roadShapes } from '../../../backend/src/http/roadShapes.js';
import { requireNodeNear } from '../../../backend/src/http/validate.js';
import { createSimRunner } from '../../../backend/src/sim/simRunner.js';
import { eventMessage, snapshotMessage, stateMessage } from '../../../backend/src/ws/messages.js';
import { findReplayBeats, REPLAY_KEYS } from './beats.js';
import { createStoryPlayer } from './storyPlayer.js';

const CITY_SEED = 42; // the same starting city as "npm run seed" and the experiment
const START_SPEED = 5;
const MAX_OPEN = 20;

/** @param {(message: { type: string, payload: any }) => void} send */
export function createLocalSim({ graphData, predictions, hospitals, story, demand, waitingSpots, send }) {
  const graph = createGraph(graphData, predictionsByEdge(predictions));
  const roads = roadShapes(graph);
  const coverage = createCoverage(graph, roads, demand);
  const expectedCalls = createExpectedCalls(graph, demand);
  const planner = createPlanner(graph, demand, { saved: waitingSpots });
  const city = cityFromSeed(buildSeedData(graph, hospitals, CITY_SEED));
  let runner;
  let player = null; // set while the story plays
  let storyTrips = null; // each patient's trip in the three runs of the story
  let lastId = 0;

  const sendEvents = (events) => events.forEach((event) => send(eventMessage(graph, event)));
  const sendSnapshot = (world) => send(snapshotMessage(graph, world, runner.getSettings()));

  function reset() {
    player = null;
    runner = createSimRunner({
      graph,
      world: createWorld(graph, city),
      speed: START_SPEED,
      planner,
      onState: (world) => send(stateMessage(graph, world, runner.getSettings())),
      onEvents: sendEvents,
    });
    sendSnapshot(runner.getWorld());
  }

  function play(options, onFinish) {
    player = createStoryPlayer({
      graph, city, script: story.script,
      onEvents: sendEvents,
      onState: (world) => send(stateMessage(graph, world, runner.getSettings())),
      onBeat: (beat) => send({ type: 'story.beat', payload: beat }),
      onFinish,
      ...options,
    });
  }

  function startStory() {
    reset();
    storyTrips ??= compareStory(graph, city, story); // always the same, so once is enough
    play({}, () => send({ type: 'story.finished', payload: storyTrips }));
  }

  /** The critical call again, with the ambulances at the planned spots. */
  function replayStory() {
    if (!storyTrips) throw new Error('Play the story first');
    reset();
    play({
      city: withSpots(city, story.plannedSpots),
      describe: (tick) => findReplayBeats({ ...tick, firstRun: storyTrips.corridor[FIRST] }),
      lastKey: REPLAY_KEYS.at(-1),
    }, () => send({ type: 'replay.finished', payload: storyTrips }));
    sendSnapshot(player.getWorld());
  }

  const commands = {
    reset,
    'story.start': startStory,
    'story.replay': replayStory,
    'story.pause': ({ paused }) => player?.setPaused(paused),
    updateSimulation: (changes) => runner.updateSettings(changes),
    trafficLevels: () => trafficLevels(graph, roads, (player ?? runner).getWorld()),
    expectedCalls: () => expectedCalls((player ?? runner).getWorld()),
    coverage: () => coverage((player ?? runner).getWorld()),
    repositionAmbulance: ({ id, nodeId }) => runner.change((world) => repositionAmbulance(graph, world, id, nodeId)),
    assignmentOptions: ({ id }) => assignmentOptions(graph, runner.getWorld(), id),
    assignAmbulance: ({ id, from, to }) => runner.change((world) => reassign(graph, world, { emergencyId: id, from, to, by: 'visitor' })),
    routeOptions: ({ id }) => routeOptionsView(graph, runner.getWorld(), id),
    chooseRoute: ({ id, via }) => runner.change((world) => chooseRoute(graph, world, { emergencyId: id, via, by: 'visitor' })),
    correctPlace: ({ id, position }) => runner.change((world) => correctPlace(graph, world, { emergencyId: id, pin: position, nodeId: requireNodeNear(graph, position, 'position').id, by: 'visitor' })),
    cancelEmergency: ({ id, reason }) => runner.change((world) => cancelEmergency(graph, world, { emergencyId: id, reason, by: 'visitor' })),
    removeCongestion: ({ id }) => runner.removeCongestion(id),
    checkPlace: ({ position }) => { requireNodeNear(graph, position, 'position'); },
    createEmergency({ type, severity, position }) {
      if (!(type in SPECIALTY_FOR_TYPE)) throw new Error('Unknown type of emergency');
      const node = requireNodeNear(graph, position, 'position');
      if (runner.getWorld().emergencies.length >= MAX_OPEN) throw new Error(`At most ${MAX_OPEN} emergencies can be open at once`);
      runner.createEmergency({ id: `call-${++lastId}`, type, severity, nodeId: node.id });
    },
    addCongestion({ position, radiusMeters, multiplier, durationMinutes }) {
      requireNodeNear(graph, position, 'position');
      const { id, edgeIds } = runner.addCongestion({
        id: `jam-${++lastId}`, position, radiusMeters, multiplier, durationSeconds: durationMinutes * 60,
      });
      if (edgeIds.length > 0) return;
      runner.removeCongestion(id);
      throw new Error('There are no roads inside that circle');
    },
  };

  return {
    start() {
      send({ type: 'city', payload: { network: { ...networkView(graph, roads), streets: streetsView(roads) }, hospitals: city.hospitals } });
      reset();
    },
    step: (elapsedMs) => (player ?? runner).step(elapsedMs),
    run(command, payload = {}) {
      if (!Object.hasOwn(commands, command)) throw new Error(`Unknown command ${command}`);
      return commands[command](payload);
    },
  };
}
