import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const file = (name) => readFileSync(new URL(`../public/${name}`, import.meta.url));

test('the page can be installed: every icon exists in the size that is promised', () => {
  const manifest = JSON.parse(file('manifest.webmanifest'));
  assert.equal(manifest.start_url, '/#/job');
  assert.ok(manifest.icons.some(({ purpose }) => purpose === 'maskable'));
  for (const { src, sizes } of [...manifest.icons, { src: '/icon-180.png', sizes: '180x180' }]) {
    const png = file(src.slice(1));
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, sizes, src);
  }
});
