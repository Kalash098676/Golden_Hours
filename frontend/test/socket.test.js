import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

test('a silent connection counts as lost, and late messages of it are ignored', async (t) => {
  mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'] });
  t.after(() => mock.timers.reset());
  const sockets = [];
  globalThis.window = { location: { origin: 'http://localhost' } };
  globalThis.WebSocket = class {
    static OPEN = 1;
    readyState = 1;
    constructor() { sockets.push(this); }
    send() {}
    close() { this.closed = true; } // without network, onclose comes much later
    say(type) { this.onmessage({ data: JSON.stringify({ type }) }); }
  };
  const { openSocket } = await import('../src/api/socket.js');
  const [log, received] = [[], []];
  const connection = openSocket({ onStatus: (status) => log.push(status), onMessage: ({ type }) => received.push(type) });
  const [first] = sockets;
  first.say('auth.ok');
  for (let i = 0; i < 10; i++) {
    mock.timers.tick(1000);
    first.say('state');
  }
  assert.deepEqual(log, ['connecting', 'live']);

  mock.timers.tick(5000);
  assert.deepEqual([log.at(-1), first.closed], ['offline', true]);
  const before = received.length;
  first.say('state');
  first.onclose({ code: 1006 });
  assert.equal(received.length, before, 'an old place is never shown as new');

  mock.timers.tick(500);
  assert.equal(sockets.length, 2, 'it connects again, once');
  sockets[1].say('auth.ok');
  assert.equal(log.at(-1), 'live');
  connection.close();
  mock.timers.tick(20_000);
  assert.deepEqual([sockets.length, log.at(-1)], [2, 'live']);
});

test('an ended login is noticed by its message, also when the close code gets lost', async (t) => {
  mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'] });
  t.after(() => mock.timers.reset());
  const sockets = [];
  globalThis.window = { location: { origin: 'http://localhost' } };
  globalThis.WebSocket = class {
    static OPEN = 1;
    readyState = 1;
    constructor() { sockets.push(this); }
    send() {}
    close() { this.closed = true; }
    say(type) { this.onmessage({ data: JSON.stringify({ type }) }); }
  };
  const { whenSessionEnds } = await import('../src/api/session.js');
  const { openSocket } = await import('../src/api/socket.js');
  const [log, reasons] = [[], []];
  whenSessionEnds((reason) => reasons.push(reason));
  openSocket({ onStatus: (status) => log.push(status), onMessage() {} });
  sockets[0].say('auth.ok');
  sockets[0].say('auth.ended');
  sockets[0].onclose({ code: 1006 });
  mock.timers.tick(20_000);
  assert.deepEqual(reasons, ['Your login has expired. Please log in again.']);
  assert.deepEqual([sockets.length, sockets[0].closed, log.at(-1)], [1, true, 'live'], 'it does not try again');
});
