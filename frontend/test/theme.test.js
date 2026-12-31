import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { chooseTheme, readTheme, watchTheme } from '../src/theme.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const early = read('public/theme.js');

/** What the early script shows for a saved value and the setting of the device. */
function start(saved, deviceIsDark) {
  const document = { documentElement: { dataset: {} } };
  const localStorage = { getItem() { if (saved === 'blocked') throw new Error('blocked'); return saved; } };
  runInNewContext(early, { document, localStorage, window: { matchMedia: () => ({ matches: deviceIsDark }) } });
  return document.documentElement.dataset.theme;
}

test('a choice counts more than the device, and without storage the device counts', () => {
  assert.deepEqual([start(null, true), start(null, false), start('light', true), start('dark', false), start('blocked', true)], ['dark', 'light', 'light', 'dark', 'dark']);
});

test('the theme is set before the page is drawn, in a way the security rules allow', () => {
  const html = read('index.html');
  assert.ok(html.indexOf('<script src="/theme.js"></script>') < html.indexOf('</head>'));
  assert.doesNotMatch(html, /<script>/);
});

test('the page follows the device only until someone chooses', (t) => {
  const saved = new Map();
  const device = { matches: true, addEventListener: (name, listener) => { device.change = listener; } };
  Object.assign(globalThis, {
    document: { documentElement: { dataset: { theme: 'light' } } },
    localStorage: { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) },
    window: { matchMedia: () => device, addEventListener() {} },
  });
  t.after(() => { for (const name of ['document', 'localStorage', 'window']) delete globalThis[name]; });
  watchTheme();
  device.change();
  assert.equal(readTheme(), 'dark');
  chooseTheme('light');
  device.change();
  assert.deepEqual([readTheme(), saved.get('goldenhour.theme')], ['light', 'light']);
});

test('text is readable on its background in both themes', () => {
  const css = read('src/styles/app.css');
  const block = (start) => Object.fromEntries([...css.slice(css.indexOf(start)).split('\n}')[0].matchAll(/(--[\w-]+): (#[0-9a-f]{6})/g)].map(([, name, value]) => [name, value]));
  const light = block(':root {');
  const dark = { ...light, ...block(":root[data-theme='dark'] {") };
  const brightness = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (a, b) => { const [x, y] = [brightness(a), brightness(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const pairs = ['--bg', '--surface', '--raised', '--tint'].flatMap((back) => [['--text', back], ['--muted', back]]);
  pairs.push(['--accent', '--surface'], ['--accent', '--accent-soft'], ['--on-accent', '--accent'], ['--on-accent', '--accent-over'], ['--green', '--green-soft'], ['--green-ink', '--green-soft'],
    ['--amber', '--amber-soft'], ['--text', '--amber-soft'], ['--red', '--red-soft'], ['--red-ink', '--red-soft'], ['--green', '--surface'], ['--red', '--surface']);
  for (const [name, theme] of Object.entries({ light, dark })) {
    for (const [front, back] of pairs) assert.ok(contrast(theme[front], theme[back]) >= 4.5, `${name}: ${front} on ${back} is ${contrast(theme[front], theme[back]).toFixed(2)}`);
    for (const fill of ['--green-fill', '--red-fill', '--vehicle']) assert.ok(contrast('#ffffff', theme[fill]) >= 4.4, `${name}: white on ${fill}`);
  }
});
