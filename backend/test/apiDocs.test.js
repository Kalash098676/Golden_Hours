// docs/API_DOCUMENTATION.md has to list exactly the routes that the server has.

import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { SPECIALTY_FOR_TYPE } from '../src/core/dispatch.js';
import { ROUTES } from './routeRoles.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const app = read('../src/http/app.js');
const docs = read('../../docs/API_DOCUMENTATION.md');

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

test('the documentation names the roles that may use each route', () => {
  const words = { Admin: ['admin'], Staff: ['admin', 'dispatcher'], Driver: ['driver'], Hospital: ['hospital'] };
  const rows = [...docs.matchAll(/^\| `(\w+) \/api([^`]+)` \| (Admin|Staff|Driver|Hospital) \|/gm)];
  assert.ok(rows.length > 80);
  const pattern = (path) => new RegExp(`^${path.replace(/:\w+/g, '[^/]+')}$`);
  for (const [, method, path, who] of rows) {
    const route = ROUTES.find(([itsMethod, itsPath]) => itsMethod === method && (itsPath === path || pattern(path).test(itsPath)));
    assert.ok(route, `${method} ${path} is not tried with every role in access.test.js`);
    assert.deepEqual(route[2], words[who], `${method} ${path}`);
  }
});

test('every setting and every collection is in the documents', () => {
  const names = [...read('../.env.example').matchAll(/^#? ?([A-Z][A-Z_]+)=/gm)].map(([, name]) => name);
  assert.ok(names.length > 20);
  const settings = read('../../docs/DEPLOYMENT.md');
  for (const name of [...names, ...[...read('../src/config.js').matchAll(/env\.([A-Z_]+)/g)].map(([, found]) => found).filter((found) => found !== 'RENDER')]) assert.ok(settings.includes(`\`${name}\``), name);
  const folder = new URL('../src/db/repositories/', import.meta.url);
  const code = [...readdirSync(folder).map((file) => readFileSync(new URL(file, folder), 'utf8')), read('../src/db/connect.js'), read('../src/db/databaseKind.js')].join();
  const database = read('../../docs/ARCHITECTURE.md');
  for (const [, name] of code.matchAll(/collection\('(\w+)'\)/g)) assert.ok(database.includes(`\`${name}\``), name);
});

test('every link between the documents leads somewhere', () => {
  const root = new URL('../../', import.meta.url);
  const files = ['README.md', ...readdirSync(new URL('docs/', root)).filter((name) => name.endsWith('.md')).map((name) => `docs/${name}`)];
  const slugs = (text) => [...text.matchAll(/^#+ (.+)$/gm)].map(([, title]) => title.trim().toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').replaceAll(' ', '-'));
  for (const file of files) {
    const text = readFileSync(new URL(file, root), 'utf8');
    for (const [, target] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^(https?:|mailto:)/.test(target)) continue;
      const [path, anchor] = target.split('#');
      const goal = path ? new URL(path, new URL(file, root)) : new URL(file, root);
      assert.ok(existsSync(goal), `${file} links to ${target}`);
      if (anchor) assert.ok(slugs(readFileSync(goal, 'utf8')).includes(anchor), `${file} links to ${target}`);
    }
  }
});
