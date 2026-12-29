import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { FEATURES, PHOTOS, PROBLEMS, SECTIONS } from '../src/components/home/content.js';
import { FLOWS } from '../src/components/home/flows.js';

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

test('every picture, menu target and link inside the page exists', () => {
  const page = read('src/pages/HomePage.jsx').toString();
  for (const [name] of FEATURES) assert.ok(read(`public/features/${name}.webp`).length > 0, name);
  for (const { photo, alt } of PROBLEMS) assert.ok(read(`public/photos/${photo}.webp`).length > 0 && alt.length > 20, photo);
  const targets = [...SECTIONS.map(([id]) => id), ...[...page.matchAll(/jump\('(\w+)'\)/g)].map(([, id]) => id)];
  assert.ok(page.includes('href="#/register"') && read('src/App.jsx').toString().includes("area === 'register'"));
  for (const id of targets) assert.ok(page.includes(`id="${id}"`), id);
});

test('every photo has an author and a licence', () => {
  assert.equal(PHOTOS.length, PROBLEMS.length);
  for (const [name, link, author, licence, licenceLink] of PHOTOS) {
    assert.ok(name && author && licence.startsWith('CC BY-SA'));
    assert.ok(link.startsWith('https://commons.wikimedia.org/') && licenceLink.startsWith('https://creativecommons.org/'));
  }
});

test('the four recorded trips are typical for the experiment', () => {
  const { cases } = JSON.parse(read('src/data/placement.json'));
  const scenarios = JSON.parse(read('src/data/scenarios.json'));
  for (const key of ['current', 'corridorOnly', 'placementOnly', 'both']) {
    const trip = scenarios.cases[key];
    assert.ok(Math.abs(trip.totalSeconds - cases[key].total.mean) < 10, key);
    assert.equal(trip.phases.at(-1).to, trip.totalSeconds);
    assert.ok(trip.lights.length > 0);
  }
});

test('the sections that moved are on the about page, and links to it lead somewhere', () => {
  const about = read('src/pages/AboutPage.jsx').toString();
  const frame = read('src/components/home/HomeFrame.jsx').toString();
  assert.ok(read('src/App.jsx').toString().includes("area === 'about'"));
  for (const id of ['how', 'features', 'technology', 'uses', 'future', 'join']) assert.ok(about.includes(`id="${id}"`), id);
  for (const [, id] of frame.matchAll(/linkTo\('about', '(\w+)'/g)) assert.ok(about.includes(`id="${id}"`), id);
});

test('every flow chart starts, ends, and explains both answers of each question', () => {
  for (const { key, boxes, link } of FLOWS) {
    assert.equal(boxes.length, 6, key); // the chart has six columns
    assert.deepEqual([boxes[0].kind, boxes.at(-1).kind], ['start', 'end']);
    assert.ok(boxes.some(({ kind }) => kind === 'question'), key);
    for (const { kind, title, text, on, aside } of boxes) {
      if (kind === 'question') assert.deepEqual([on, aside[0]].sort(), ['No', 'Yes'], title);
      else assert.ok(text, title);
    }
    assert.ok(['#/login', '#/demo', '#/register'].includes(link[0]));
  }
});
