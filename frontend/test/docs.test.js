// The pitch must not promise anything that the experiments did not measure.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const inOneLine = (text) => text.replace(/\s+/g, ' ');
const [readme, demo] = [read('README.md'), read('docs/DEMO.md')];
const placement = JSON.parse(read('docs/placement.json'));
const cost = JSON.parse(read('docs/cost.json'));
const saved = (key) => Math.round(placement.savedComparedWithCurrent[key].total.meanSaved);

test('the pitch is the same in both documents, short, and has the measured numbers', () => {
  const pitch = demo.match(/"GoldenHour simulates[^"]+"/)[0];
  assert.ok(readme.includes(pitch));
  assert.ok(pitch.split(/\s+/).length <= 85, 'about 30 seconds');
  assert.ok(inOneLine(pitch).includes(
    `better waiting spots saved ${saved('placementOnly')} seconds per trip, green lights ${saved('corridorOnly')}, and both together ${saved('both')}`,
  ));
  assert.ok(inOneLine(pitch).includes(`${placement.testPatients} simulated patients`));
});

test('the answers about who waits longer have the measured numbers', () => {
  const slower = `${placement.savedComparedWithCurrent.both.total.slower} of ${placement.testPatients}`;
  const [critical, serious, normal] = cost.bySeverity.waits.map(({ policy }) => Math.round(policy.extraDelay.mean));
  for (const text of [readme, demo]) {
    assert.ok(text.includes(slower));
    assert.ok(inOneLine(text).includes(`about ${critical} seconds`));
  }
  assert.ok(inOneLine(demo).includes(`about ${critical} seconds longer for a critical trip, ${serious} for a serious one and ${normal} for a normal one`));
  assert.ok(inOneLine(demo).includes(`A critical trip saves ${Math.round(cost.bySeverity.waits[0].policy.saved.mean)} seconds`));
});

test('links between the two documents lead to a heading', () => {
  const slugs = (text) => [...text.matchAll(/^#+ (.+)$/gm)].map(([, title]) => title.toLowerCase().replace(/[^\p{L}\p{N} -]/gu, '').replaceAll(' ', '-'));
  for (const [, id] of readme.matchAll(/docs\/DEMO\.md#([\w-]+)/g)) assert.ok(slugs(demo).includes(id), id);
  for (const [, id] of [...demo.matchAll(/README\.md#([\w-]+)/g), ...readme.matchAll(/\]\(#([\w-]+)\)/g)]) assert.ok(slugs(readme).includes(id), id);
});
