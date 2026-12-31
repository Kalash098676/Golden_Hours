import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { setupSteps } from '../src/driverSteps.js';
import { BLOCKED, shareLocation } from '../src/shareLocation.js';

/** A phone whose GPS and clock the test controls. */
function fakePhone(options) {
  const phone = { sent: [], readings: [], log: [], time: 0, watches: 0, stopped: 0 };
  phone.end = shareLocation({
    geolocation: {
      watchPosition(onPlace, onProblem) {
        phone.watches += 1;
        phone.place = (latitude, longitude) => onPlace({ coords: { latitude, longitude, accuracy: 9 }, timestamp: phone.time });
        phone.fail = (code) => onProblem({ code });
        return phone.watches;
      },
      clearWatch() {},
    },
    now: () => phone.time,
    toSend: (real) => real,
    send: async (position, reading) => { phone.sent.push(position); phone.readings.push(reading); if (phone.offline) throw new Error('offline'); },
    stop: async () => { phone.stopped += 1; },
    onSent: () => phone.log.push('sent'),
    onError: () => phone.log.push('error'),
    onNoLocation: (code) => phone.log.push(`none ${code}`),
    onSilent: (silent) => { phone.silent = silent; },
    ...options,
  });
  phone.wait = async (seconds) => {
    for (let i = 0; i < seconds / 2; i++) {
      phone.time += 2000;
      mock.timers.tick(2000);
      await new Promise((resolve) => setImmediate(resolve));
    }
  };
  return phone;
}

test('a location is sent every 2 seconds, and a silent phone warns after 30', async (t) => {
  mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  t.after(() => mock.timers.reset());
  const phone = fakePhone({ keepLast: false });
  phone.place(1, 2);
  await phone.wait(6);
  assert.deepEqual(phone.sent, [[1, 2], [1, 2], [1, 2]], 'also while it stands still');
  phone.offline = true;
  await phone.wait(28);
  assert.equal(phone.silent, false);
  await phone.wait(4);
  assert.equal(phone.silent, true);
  phone.offline = false;
  await phone.wait(4);
  assert.equal(phone.silent, false);
  await phone.end();
  await phone.end();
  await phone.wait(4);
  assert.equal(phone.stopped, 1);
});

test('each place says how good and how old it is, and a phone that reports nothing is asked again', async (t) => {
  mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  t.after(() => mock.timers.reset());
  const phone = fakePhone({ keepLast: false });
  phone.place(1, 2);
  await phone.wait(8);
  assert.equal(phone.watches, 1);
  assert.deepEqual(phone.readings.map(({ accuracy, capturedAt, sentAt }) => [accuracy, capturedAt, sentAt]), [[9, 0, 2000], [9, 0, 4000], [9, 0, 6000], [9, 0, 8000]]);
  assert.deepEqual(phone.readings.map(({ sequence }) => sequence), [1, 2, 3, 4]);
  await phone.wait(2);
  assert.equal(phone.watches, 2);
  await phone.wait(8);
  assert.equal(phone.watches, 2, 'not again before another 10 seconds');
  phone.place(1, 2);
  await phone.wait(2);
  assert.equal(phone.readings.at(-1).capturedAt, 18_000);
  await phone.end();
});

test('during a GPS gap a driver sends nothing old, and the phone is asked again', async (t) => {
  mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  t.after(() => mock.timers.reset());
  const phone = fakePhone({ keepLast: false });
  phone.place(1, 2);
  await phone.wait(2);
  phone.fail(3);
  await phone.wait(8);
  assert.deepEqual([phone.sent.length, phone.watches], [1, 2]);
  phone.place(1, 3);
  await phone.wait(2);
  assert.deepEqual(phone.sent.at(-1), [1, 3]);
  phone.fail(BLOCKED);
  assert.equal(phone.log.at(-1), 'none 1');
  await phone.end();

  const invited = fakePhone({});
  invited.place(5, 6);
  invited.fail(3);
  await invited.wait(2);
  assert.deepEqual(invited.sent, [[5, 6]], 'an invited phone keeps its last place');
  await invited.end();
});

test('without any location the page is told at once', () => {
  const phone = fakePhone({});
  phone.fail(2);
  assert.deepEqual([phone.log, phone.sent], [['none 2'], []]);
  phone.end();
});

test('the checklist is complete only on duty with a location', () => {
  const steps = (duty, location, sharing = false) => Object.values(setupSteps({ duty, location }, sharing));
  assert.deepEqual(steps('SIMULATED', 'DEMO'), [false, false, false]);
  assert.deepEqual(steps('NEW', null), [false, false, false], 'a new ambulance has to be confirmed too');
  assert.deepEqual(steps('OFF', null), [true, false, false]);
  assert.deepEqual(steps('OFF', 'DEMO'), [true, true, false]);
  assert.deepEqual(steps('ON', 'DEMO'), [true, true, true]);
  assert.deepEqual(steps('ON', 'GPS', true), [true, true, true]);
  assert.deepEqual(steps('ON', 'GPS'), [true, false, false], 'after a reload this device shares nothing');
  assert.deepEqual(steps('ON', 'LOST', true), [true, false, false]);
});
