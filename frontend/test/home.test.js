import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url));

test('the link preview shows the numbers of the saved experiment', () => {
  const html = read('index.html').toString();
  const { cases, savedComparedWithCurrent, testPatients } = JSON.parse(read('src/data/placement.json'));
  const content = (name) => html.match(new RegExp(`(?:name|property)="${name}" content="([^"]+)"`))[1];
  const saved = `${Math.round(savedComparedWithCurrent.both.total.meanSaved)} seconds`;
  assert.ok(content('description').includes(saved));
  assert.ok(content('og:description').includes(saved) && content('og:description').includes(`${testPatients} simulated`));
  for (const key of ['current', 'corridorOnly', 'placementOnly', 'both']) {
    assert.ok(content('og:image:alt').includes(`${Math.round(cases[key].total.mean)}`), key);
  }
});

test('the preview picture has the size that the page promises', () => {
  const png = read('public/preview.png');
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);
});

test('every feature picture and every menu target exists', () => {
  const page = read('src/pages/HomePage.jsx').toString();
  const pictures = [...page.matchAll(/<Shot name="(\w+)"/g)].map(([, name]) => name);
  assert.ok(pictures.length >= 6);
  for (const name of pictures) assert.ok(read(`public/features/${name}.webp`).length > 0, name);
  const targets = [...page.match(/const SECTIONS = (.*);/)[1].matchAll(/\['(\w+)'/g)].map(([, id]) => id);
  for (const id of targets) assert.ok(page.includes(`id="${id}"`), id);
});
