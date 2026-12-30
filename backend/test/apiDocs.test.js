// docs/API.md has to list exactly the routes that the server has.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { SPECIALTY_FOR_TYPE } from '../src/core/dispatch.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const app = read('../src/http/app.js');
const docs = read('../../docs/API.md');

/** Every route with its full address, found in the source code. */
function routes() {
  const files = ['../src/http/auth.js', '../src/http/audit.js', ...readdirSync(new URL('../src/http/routes/', import.meta.url)).map((file) => `../src/http/routes/${file}`)];
  const found = [...app.matchAll(/app\.get\('([^']+)'/g)].map(([, path]) => `GET ${path}`);
  for (const file of files) {
    // One file can hold two routers, such as the one for visitors and the one for admins.
    for (const part of read(file).split(/export function /).slice(1)) {
      const list = [...part.matchAll(/router\.(get|post|patch|put|delete)\('([^']+)'/g)];
      if (list.length === 0) continue;
      const name = part.match(/^\w+/)[0];
      const prefix = app.match(new RegExp(`app\\.use\\('([^']+)', ${name}\\(`))?.[1];
      assert.ok(prefix, `${name} is not used by the app`);
      for (const [, method, path] of list) found.push(`${method.toUpperCase()} ${(prefix + path).replace(/\/$/, '')}`);
    }
  }
  return found;
}

test('the documentation lists every route, and no other', () => {
  const documented = [...docs.matchAll(/^\| `((?:GET|POST|PATCH|PUT|DELETE) [^`]+)`/gm)].map(([, route]) => route);
  assert.deepEqual(documented.toSorted(), routes().toSorted());
  assert.ok(documented.length > 60);
});

test('the documentation names the types and messages that the server knows', () => {
  for (const type of Object.keys(SPECIALTY_FOR_TYPE)) assert.ok(docs.includes(`\`${type}\``), type);
  const messages = [...read('../src/ws/messages.js').matchAll(/type: '([a-z]+(?:\.[a-z]+)?)'/g)].map(([, type]) => type);
  for (const type of messages) assert.ok(docs.includes(`\`${type}\``), type);
});
