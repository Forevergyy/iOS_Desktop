const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DesktopStore } = require('../lib/store.js');

function makeStore(overrides = {}) {
  const watchers = [];
  const store = new DesktopStore({
    roots: [
      { path: 'D:\\Desktop', root: 'user' },
      { path: 'C:\\Users\\Public\\Desktop', root: 'public' },
    ],
    scan: async () => [],
    categorizeAll: () => [],
    iconCache: { get: async () => null },
    config: {},
    watchFactory: (root, cb) => { watchers.push({ root, cb }); return { close() {} }; },
    ...overrides,
  });
  return { store, watchers };
}

test('start 后快照可用且监听两个桌面根', async () => {
  const { store, watchers } = makeStore();
  await store.start();
  assert.equal(store.getSnapshot().version, 1);
  assert.equal(watchers.length, 2);
  store.dispose();
});

test('watch 变化防抖 300ms 后只重建一次快照', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let scans = 0;
  const { store, watchers } = makeStore({ scan: async () => { scans++; return []; } });
  await store.start();
  const updated = new Promise(resolve => store.once('update', resolve));
  watchers[0].cb(); watchers[0].cb(); watchers[1].cb();
  t.mock.timers.tick(299);
  assert.equal(scans, 1);
  t.mock.timers.tick(1);
  const snap = await updated;
  assert.equal(snap.version, 2);
  assert.equal(scans, 2);
  store.dispose();
});

test('refresh 失败时保留旧快照且不抛出', async () => {
  let call = 0;
  const { store } = makeStore({
    scan: async () => { call++; if (call > 1) throw new Error('boom'); return []; },
  });
  await store.start();
  await store.refresh();
  assert.equal(store.getSnapshot().version, 1);
  store.dispose();
});
