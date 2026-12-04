const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { IconCache } = require('../lib/icons.js');

const item = (p, mtimeMs = 1, size = 2) => ({ path: p, mtimeMs, size });

test('首次提取后命中缓存，不重复调用 getIcon', async () => {
  let calls = 0;
  const cache = new IconCache({
    cacheDir: mkdtempSync(join(tmpdir(), 'icon-')),
    getIcon: async () => { calls++; return 'data:image/png;base64,AAA'; },
  });
  const it = item('C:\\a.lnk');
  assert.equal(await cache.get(it), 'data:image/png;base64,AAA');
  assert.equal(await cache.get(it), 'data:image/png;base64,AAA');
  assert.equal(calls, 1);
});

test('mtime/size 变化使缓存失效', async () => {
  let calls = 0;
  const cache = new IconCache({
    cacheDir: mkdtempSync(join(tmpdir(), 'icon-')),
    getIcon: async () => { calls++; return 'data:image/png;base64,AAA'; },
  });
  await cache.get(item('C:\\a.lnk', 1));
  await cache.get(item('C:\\a.lnk', 2));
  assert.equal(calls, 2);
});

test('缓存版本变化使旧缓存失效', async () => {
  const cacheDir = mkdtempSync(join(tmpdir(), 'icon-'));
  let calls = 0;
  const getIcon = async () => { calls++; return 'data:image/png;base64,AAA'; };
  const it = item('C:\\a.lnk');
  await new IconCache({ cacheDir, version: 'v1', getIcon }).get(it);
  await new IconCache({ cacheDir, version: 'v2', getIcon }).get(it);
  assert.equal(calls, 2);
});

test('getIcon 失败返回 null 且不缓存', async () => {
  let calls = 0;
  const cache = new IconCache({
    cacheDir: mkdtempSync(join(tmpdir(), 'icon-')),
    getIcon: async () => { calls++; throw new Error('boom'); },
  });
  assert.equal(await cache.get(item('C:\\b.lnk')), null);
  assert.equal(await cache.get(item('C:\\b.lnk')), null);
  assert.equal(calls, 2);
});
