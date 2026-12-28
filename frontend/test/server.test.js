import assert from 'node:assert/strict';
import { test } from 'node:test';
import { apiUrl, socketUrl } from '../src/api/server.js';

test('requests stay on the same address unless a backend is set', () => {
  assert.equal(apiUrl('/races'), '/api/races');
  assert.equal(apiUrl('/races', 'https://x.onrender.com'), 'https://x.onrender.com/api/races');
  assert.equal(socketUrl('http://localhost:5173'), 'ws://localhost:5173/ws');
  assert.equal(socketUrl('https://x.onrender.com'), 'wss://x.onrender.com/ws');
});
