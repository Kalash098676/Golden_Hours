// Searching the map, the place of the viewer, and what people read about a real position.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeTracking } from '../src/labels.js';
import { findPlaces, fixedPlaces, formatMeters, metersBetween, metersOutside, streetAt } from '../src/map/places.js';
import { askOwnPlace } from '../src/ownPlace.js';

const city = {
  roads: [[[12.97, 77.64], [12.98, 77.64]], [[12.98, 77.64], [12.981, 77.64]], [[12.97, 77.64], [12.97, 77.65]]],
  streets: [{ name: '100 Feet Road' }, { name: '100 Feet Road' }, { name: null }],
  junctions: [{ id: 'j', name: 'CMH Road / 100 Feet Road', position: [12.98, 77.64] }],
};
const places = fixedPlaces(city, [{ id: 'h', name: 'Sujatha Hospital', position: [12.975, 77.645] }]);

test('the search finds hospitals, streets, junctions and coordinates, best match first', () => {
  assert.deepEqual(findPlaces('100 feet', places).map(({ kind }) => kind), ['street', 'junction'], 'a street with two parts is listed once');
  assert.equal(findPlaces('hosp suj', places)[0].id, 'h');
  assert.deepEqual(findPlaces('12.975, 77.641', places)[0].position, [12.975, 77.641]);
  assert.deepEqual(findPlaces('99, 200', places), []);
  assert.deepEqual(findPlaces('x', places), []);
  assert.deepEqual(findPlaces('Paris', places), [], 'it never invents a place');
});

test('a street name is given only close to that street', () => {
  assert.equal(streetAt([12.975, 77.6402], city), '100 Feet Road');
  assert.equal(streetAt([12.975, 77.645], city), null);
});

test('distances', () => {
  assert.ok(Math.abs(metersBetween([12.97, 77.64], [12.98, 77.64]) - 1112) < 2);
  assert.equal(metersOutside([12.975, 77.645], city.roads), 0);
  assert.ok(metersOutside([13.1, 77.645], city.roads) > 13_000);
  assert.deepEqual([formatMeters(234), formatMeters(5432)], ['230 m', '5.4 km']);
});

test('the own place: the real one, or a reason, and never an invented one', async () => {
  const works = { getCurrentPosition: (done) => done({ coords: { latitude: 12.9, longitude: 77.6, accuracy: 12 } }) };
  assert.deepEqual(await askOwnPlace(works), { position: [12.9, 77.6], accuracy: 12 });
  const refuses = (code) => ({ getCurrentPosition: (_, fail) => fail({ code }) });
  await assert.rejects(askOwnPlace(refuses(1)), /does not allow/);
  await assert.rejects(askOwnPlace(refuses(2)), /does not know/);
  await assert.rejects(askOwnPlace(refuses(3)), /too long/);
  await assert.rejects(askOwnPlace(null), /cannot tell/);
});

test('a place is called live only if it is real and new', () => {
  const text = (ambulance) => describeTracking(ambulance).text;
  const gps = { accuracy: 8, ageSeconds: 3, speedKmh: 30, heading: 90 };
  assert.equal(text({ location: 'GPS', gps }), 'LIVE GPS');
  assert.equal(text({ location: 'GPS', gps: { ...gps, ageSeconds: 40 } }), 'LAST LOCATION RECEIVED');
  assert.equal(text({ location: 'LOST', gps }), 'GPS SIGNAL LOST');
  assert.equal(text({ location: 'DEMO' }), 'SIMULATED');
  assert.equal(text({ location: null }), 'SIMULATED');
  assert.notEqual(text({ location: 'GPS', gps: null }), 'LIVE GPS', 'its age is not known');
});
