import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CONDITIONS, MEASURES, METHODS, showDifference } from '../src/dayStudy.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const study = JSON.parse(read('src/data/days.json'));

test('the website shows the same study as the documents', () => {
  assert.deepEqual(study, JSON.parse(read('../docs/days.json')));
});

test('every condition, method and measure of the study has a name and a value', () => {
  assert.deepEqual(Object.keys(study.conditions), Object.keys(CONDITIONS));
  for (const [key, { methods, comparisons }] of Object.entries(study.conditions)) {
    assert.ok(!CONDITIONS[key].text(study.assumptions).includes('undefined'), key);
    assert.deepEqual(Object.keys(methods), Object.keys(METHODS));
    // The same patients for every method, or the comparison would not be fair.
    assert.equal(new Set(Object.values(methods).map(({ calls }) => calls)).size, 1);
    for (const method of Object.values(methods)) {
      for (const { of, show } of Object.values(MEASURES)) assert.ok(Number.isFinite(of(method)) && show(of(method)));
    }
    for (const { from, to } of comparisons) assert.ok(METHODS[from] && METHODS[to]);
  }
});

test('a difference is called clear only when the test says so, and a loss is not hidden', () => {
  assert.deepEqual(showDifference({ mean: 12.34, confidence95: [5, 20], significant: true }, 'meanResponse'),
    { change: '12.3 s faster', interval: '5.0 to 20.0', verdict: 'Clearly better' });
  assert.deepEqual(showDifference({ mean: -3, confidence95: [-5, -1], significant: true }, 'withinTarget'),
    { change: '3.0 points fewer', interval: '-5.0 to -1.0', verdict: 'Clearly worse' });
  assert.equal(showDifference({ mean: 2, confidence95: [-1, 5], significant: false }, 'p90Response').verdict, 'Could be luck');
});

test('the texts about the results say what the study found', () => {
  const find = (condition, from, to) => study.conditions[condition].comparisons.find((item) => item.from === from && item.to === to);
  const readme = read('../README.md');
  for (const [condition, { methods }] of Object.entries(study.conditions)) {
    const { meanResponse } = find(condition, 'current', 'planned');
    assert.ok(meanResponse.significant && meanResponse.mean > 0, condition);
    for (const key of ['current', 'corridorOnly', 'planned', 'both']) assert.ok(readme.includes(`| ${methods[key].meanResponse.toFixed(1)} s |`), `${condition} ${key}`);
    assert.ok(readme.includes(`${meanResponse.mean.toFixed(1)} s (${meanResponse.confidence95.map((value) => value.toFixed(1)).join(' to ')})`));
  }
  assert.equal(find('surge', 'current', 'planned').p90Response.significant, false);
  const { current, planned } = study.conditions.surge.methods;
  assert.ok(readme.includes(`${planned.unserved} of ${planned.calls}, ${current.unserved} with the current spots`));
});
