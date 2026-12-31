import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tilesFrom } from '../src/map/tiles.js';

test('without a setting the demo keeps the tiles of OpenStreetMap', () => {
  const { url, origin, attribution } = tilesFrom({});
  assert.equal(url, 'https://tile.openstreetmap.org/{z}/{x}/{y}.png');
  assert.equal(origin, 'https://tile.openstreetmap.org');
  assert.match(attribution, /OpenStreetMap/);
});

test('another provider is used, allowed and named, and OpenStreetMap is still named', () => {
  const { url, origin, attribution } = tilesFrom({ VITE_TILE_URL: 'https://tiles.example.com/a/{z}/{x}/{y}.png?key=k', VITE_TILE_CREDIT: 'Example <Maps>' });
  assert.equal(url, 'https://tiles.example.com/a/{z}/{x}/{y}.png?key=k');
  assert.equal(origin, 'https://tiles.example.com');
  assert.match(attribution, /^&copy; Example &#60;Maps&#62; .*OpenStreetMap/);
});

test('a wrong address stops the build instead of showing an empty map', () => {
  for (const url of ['http://tiles.example.com/{z}/{x}/{y}.png', 'https://tiles.example.com/map.png', 'https://{s}.example.com/{z}/{x}/{y}.png', "https://x.com;script-src/{z}/{x}/{y}"]) {
    assert.throws(() => tilesFrom({ VITE_TILE_URL: url }), /VITE_TILE_URL/, url);
  }
});
