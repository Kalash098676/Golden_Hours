import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { FAQ, FEATURES, JOURNEY, NEXT_PAGES, PHOTOS, PROBLEMS, REASONS, SIGNAL_HELP, STEPS } from '../src/components/home/content.js';
import { stepAt, subtitles } from '../src/components/home/guide.js';
import { curvePath, lengthAtHeight } from '../src/components/home/curve.js';
import { FLOWS } from '../src/components/home/flows.js';
import { APP_PATHS, isKnown, MOVED, PUBLIC_PAGES, readPath } from '../src/publicPages.js';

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

const PAGE_FILES = { home: 'HomePage', solution: 'SolutionPage', results: 'ResultsPage', guide: 'GuidePage', hospitals: 'HospitalsPage' };
const about = read('src/components/home/About.jsx').toString();
const pageSource = (key) => read(`src/pages/${PAGE_FILES[key]}.jsx`).toString() + (key === 'home' ? about : '');

test('every picture exists', () => {
  for (const [name] of FEATURES) assert.ok(read(`public/features/${name}.webp`).length > 0, name);
  assert.ok(read('public/features/hospital.webp').length > 0);
  for (const { photo, alt } of PROBLEMS) assert.ok(read(`public/photos/${photo}.webp`).length > 0 && alt.length > 20, photo);
});

test('every page of the menu exists, and old links lead to a part that exists', () => {
  const app = read('src/App.jsx').toString();
  assert.deepEqual(Object.keys(PUBLIC_PAGES), Object.keys(PAGE_FILES));
  for (const [key, file] of Object.entries(PAGE_FILES)) assert.ok(app.includes(`${key}: lazy(() => import('./pages/${file}.jsx'))`), key);
  for (const [old, target] of Object.entries(MOVED)) {
    const [page, id] = target.split('/');
    assert.ok(!Object.hasOwn(MOVED, target), `${old} must not lead to another old link`);
    assert.ok(!id || pageSource(page).includes(`id="${id}"`), target);
  }
  for (const [page] of NEXT_PAGES) assert.ok(PUBLIC_PAGES[page], page);
});

test('every chapter of the video guide has a video, a picture and steps in order', () => {
  const guide = JSON.parse(read('src/data/guide.json'));
  assert.equal(new Set(guide.map(({ key }) => key)).size, guide.length);
  for (const { key, name, who, seconds, steps } of guide) {
    assert.equal(read(`public/guide/${key}.webm`).readUInt32BE(0), 0x1a45dfa3, key); // how each WebM file starts
    assert.ok(read(`public/guide/${key}.jpg`).length > 0 && name && who, key);
    assert.ok(steps.length >= 4 && steps[0].at < 1 && steps.at(-1).at < seconds, key);
    steps.forEach(({ at, title, text }, i) => assert.ok(title && text && (i === 0 || at > steps[i - 1].at), `${key}: ${title}`));
  }
});

test('the step next to the video follows its time', () => {
  const steps = [{ at: 0.2, title: 'A', text: 'a.' }, { at: 5, title: 'B', text: 'b.' }];
  assert.deepEqual([0, 0.2, 4.9, 5, 60].map((second) => stepAt(steps, second)), [0, 0, 0, 1, 1]);
  assert.deepEqual(subtitles({ steps, seconds: 9 }), [{ from: 0, to: 5, text: 'A. a.' }, { from: 5, to: 9, text: 'B. b.' }]);
});

test('an old address is replaced, and every other address stays', (t) => {
  const replaced = [];
  globalThis.window = { location: { hash: '' }, history: { replaceState: (state, title, url) => replaced.push(url) } };
  t.after(() => { delete globalThis.window; });
  const open = (hash) => { window.location.hash = hash; return readPath(); };
  assert.equal(open('#/home/results'), 'results');
  assert.equal(open('#/about/faq'), 'home/faq');
  assert.deepEqual(replaced, ['#/results', '#/home/faq']);
  for (const path of ['', 'home', 'home/how', 'home/about', 'register/abc', 'constructor']) assert.equal(open(`#/${path}`), path);
  assert.equal(replaced.length, 2);
});

test('an unknown address is not found, and never shows the login', () => {
  const app = read('src/App.jsx').toString();
  assert.deepEqual([...app.matchAll(/\{ path: '(\w+)'/g)].map(([, path]) => path), APP_PATHS);
  assert.ok(app.indexOf('<NotFoundPage') < app.indexOf('<LoginPage'));
  for (const path of ['', 'login', 'demo', 'home/how', 'home/about', 'register', 'register/abc', 'phone/abc', ...APP_PATHS]) assert.equal(isKnown(path), true, path);
  for (const path of ['nothing', 'demo/x', 'live/x', 'phone', 'phone/', 'constructor', 'Home', '/']) assert.equal(isKnown(path), false, path);
});

test('home explains four steps, ends with About, and the zigzag has eight steps with one branch', () => {
  for (const id of ['why', 'how', 'ideas', 'roles', 'stage', 'try', 'proof', 'more', 'about']) assert.ok(pageSource('home').includes(`id="${id}"`), id);
  assert.deepEqual([STEPS.length, REASONS.length], [4, 4]);
  assert.match(read('src/pages/HomePage.jsx').toString(), /<About \/>\s*<\/HomeFrame>/);
  assert.equal(JOURNEY.length, 8);
  assert.deepEqual(JOURNEY.filter(({ branch }) => branch).map(({ title }) => title), ['Signals react']);
  const scenes = read('src/components/home/Scenes.jsx').toString();
  for (const scene of [...JOURNEY.map((step) => step.scene), ...STEPS.map(([name]) => name)]) assert.match(scenes, new RegExp(`^  ${scene}: <>`, 'm'));
});

test('the severity cards describe the priorities that were measured', () => {
  const { bySeverity } = JSON.parse(read('src/data/cost.json'));
  for (const driving of [bySeverity.waits, bySeverity.careful]) {
    assert.deepEqual(driving.map(({ severity }) => severity), [1, 2, 3]);
    assert.deepEqual(driving.map(({ priority }) => priority), ['FULL', 'LIMITED', 'NONE']);
  }
  assert.deepEqual(Object.keys(SIGNAL_HELP), ['1', '2', '3']);
});

test('the line of the zigzag goes through every step and only downwards', () => {
  assert.equal(curvePath([[10, 0], [30, 100], [10, 200]]), 'M10 0C10 50 30 50 30 100C30 150 10 150 10 200');
  const pointAt = (length) => ({ y: length / 2 }); // a line twice as long as it is high
  assert.ok(Math.abs(lengthAtHeight(400, pointAt, 50) - 100) <= 0.5);
  assert.ok(lengthAtHeight(400, pointAt, -20) <= 0.5);
  assert.equal(lengthAtHeight(400, pointAt, Infinity), 400);
});

test('nothing is hidden before the script has seen that it is off the screen', () => {
  const css = read('src/styles/home.css').toString();
  assert.match(css, /\[data-reveal\]\.waiting \{ opacity: 0/);
  assert.doesNotMatch(css, /\[data-reveal\] \{[^}]*opacity: 0/);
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

test('the questions start with the emergency numbers, and no visitor has to know a method', () => {
  assert.match(FAQ[0].join(' '), /ambulance now.*112 or 108/);
  assert.doesNotMatch(FAQ.flat().join(' '), /Dijkstra|A\*|algorithm|Random Forest|MongoDB|React/);
  assert.equal(new Set(FAQ.map(([question]) => question)).size, FAQ.length);
});
