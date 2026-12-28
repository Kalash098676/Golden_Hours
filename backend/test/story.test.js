import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSeedData } from '../src/core/seedData.js';
import { cityFromSeed, FIRST, runStory, SECOND } from '../src/core/story.js';
import { loadGraphWithPredictions, readDataFile } from '../src/loadGraph.js';

const graph = await loadGraphWithPredictions();
const city = cityFromSeed(buildSeedData(graph, (await readDataFile('hospitals.json')).hospitals, 42));
const { script } = await readDataFile('story.json');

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
