import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LANGUAGES, TEXTS } from '../src/driverText.js';
import { isInArea, MAP_CENTRE, shiftToMap } from '../src/map/shift.js';

test('a phone far away starts in the middle of the map and moves the same way', () => {
  const delhi = [28.6139, 77.209];
  assert.equal(isInArea(delhi), false);
  assert.equal(isInArea(delhi, [28, 77, 29, 78]), true, 'the server can name another area');
  assert.deepEqual(shiftToMap(delhi, delhi), MAP_CENTRE);
  // 100 m east in Delhi is also 100 m east on the map, although a degree is longer there.
  const degrees = (metres, latitude) => metres / (111_320 * Math.cos((latitude * Math.PI) / 180));
  const [lat, lon] = shiftToMap([delhi[0] + 0.001, delhi[1] + degrees(100, delhi[0])], delhi);
  assert.ok(Math.abs(lat - MAP_CENTRE[0] - 0.001) < 1e-9);
  assert.ok(Math.abs(lon - MAP_CENTRE[1] - degrees(100, MAP_CENTRE[0])) < 1e-9);
  assert.ok(isInArea(shiftToMap([0, -179.999], [0, 179.999])), 'across the date line');
});

test('every language has every text', () => {
  assert.deepEqual(Object.keys(TEXTS), Object.keys(LANGUAGES));
  const shape = (value) => (typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, shape(item)])) : typeof value);
  for (const [language, texts] of Object.entries(TEXTS)) {
    assert.deepEqual(shape(texts), shape(TEXTS.en), language);
    assert.match(texts.arriving('1:05', 40), /1:05.*40/);
  }
});
