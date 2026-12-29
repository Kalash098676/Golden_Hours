import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { buildSeedData } from '../src/core/seedData.js';
import { cityFromSeed, compareStory, FIRST, runStory, SECOND } from '../src/core/story.js';
import { loadGraphWithPredictions, readDataFile } from '../src/loadGraph.js';

const graph = await loadGraphWithPredictions();
const city = cityFromSeed(buildSeedData(graph, (await readDataFile('hospitals.json')).hospitals, 42));
const story = await readDataFile('story.json');
const { script } = story;

test('every moment of the story really happens, in order', () => {
  const { log, trips } = runStory(graph, city, script);
  const when = (check) => log.find(check)?.at ?? NaN;
  const first = (check) => when(({ emergency }) => emergency?.id === FIRST && check(emergency));
  const moments = [
    first(({ status }) => status === 'TO_PATIENT'),
    when(({ type }) => type === 'TRAFFIC_UPDATED'),
    first(({ reroutes }) => reroutes.length > 0),
    when(({ type }) => type === 'SIGNAL_DECISION'),
    first(({ status }) => status === 'COMPLETED'),
  ];
  assert.ok(moments.every((time, i) => i === 0 || time >= moments[i - 1]), `${moments}`);

  const { winner, loser } = log.find(({ type }) => type === 'SIGNAL_DECISION').decision;
  assert.ok(winner.severity < loser.severity, 'the more urgent patient goes first');
  assert.equal(trips[FIRST].reroutes, 1);
});

test('the story is repeatable, and the corridor is its only difference', () => {
  assert.deepEqual(runStory(graph, city, script), runStory(graph, city, script));
  const normal = runStory(graph, city, script, { corridorEnabled: false });
  assert.ok(normal.log.every(({ type }) => type !== 'SIGNAL_DECISION'));
  for (const id of [FIRST, SECOND]) assert.ok(normal.trips[id].totalSeconds > 0);
});

test('the planned spots are those of the experiment, and they help the critical patient', async () => {
  const study = JSON.parse(await readFile(new URL('../../docs/placement.json', import.meta.url)));
  assert.deepEqual(story.plannedSpots, study.plannedSpots.map(({ nodeId }) => nodeId));
  const { normal, corridor, planned } = compareStory(graph, city, story);
  assert.ok(planned[FIRST].totalSeconds < corridor[FIRST].totalSeconds);
  assert.ok(corridor[FIRST].totalSeconds < normal[FIRST].totalSeconds);

  // The card says that most of this gain comes from missing the jam.
  const quiet = compareStory(graph, city, { ...story, script: script.filter(({ congestion }) => !congestion) });
  const gain = (runs) => runs.corridor[FIRST].totalSeconds - runs.planned[FIRST].totalSeconds;
  assert.equal(planned[FIRST].reroutes, 0);
  assert.ok(gain(quiet) < gain({ corridor, planned }) / 2, `${gain(quiet)} s without the jam`);
});
