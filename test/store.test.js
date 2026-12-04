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

test('构造时传入初始快照，start 前即可读取', async () => {
  const initialSnapshot = { version: 7, items: [], categories: [{ name: '数学', items: [] }] };
  const { store } = makeStore({ initialSnapshot });
  assert.equal(store.getSnapshot(), initialSnapshot);
  await store.start();
  assert.equal(store.getSnapshot().version, 8);
  store.dispose();
});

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

test('持续事件不会饿死刷新：最多 maxWaitMs 也会刷新一次', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let scans = 0;
  const { store, watchers } = makeStore({ scan: async () => { scans++; return []; } });
  await store.start();
  const updated = new Promise(resolve => store.once('update', resolve));
  for (let i = 0; i < 5; i++) {
    watchers[0].cb();
    t.mock.timers.tick(200);
  }
  assert.equal(scans, 2);
  await updated;
  store.dispose();
});

test('watcher 报错后自动重建', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const made = [];
  const store = new DesktopStore({
    roots: [{ path: 'D:\\Desktop', root: 'user' }],
    scan: async () => [],
    categorizeAll: () => [],
    iconCache: { get: async () => null },
    config: {},
    watchFactory: (root, cb) => {
      const watcher = {
        root,
        cb,
        listeners: {},
        on(event, fn) { this.listeners[event] = fn; },
        close() {},
        emit(event) { if (this.listeners[event]) this.listeners[event](); },
      };
      made.push(watcher);
      return watcher;
    },
    rearmDelayMs: 2000,
  });
  await store.start();
  assert.equal(made.length, 1);
  made[0].emit('error');
  t.mock.timers.tick(2000);
  assert.equal(made.length, 2);
  store.dispose();
});

test('refresh 把 orders 与 groupOrder 传给分类函数', async () => {
  let received;
  const { store } = makeStore({
    config: { orders: { 工具: ['a.lnk'] }, groupOrder: ['数学'] },
    categorizeAll: (items, overrides, customGroups, orders, groupOrder) => {
      received = { orders, groupOrder };
      return [];
    },
  });
  await store.start();
  assert.deepEqual(received, { orders: { 工具: ['a.lnk'] }, groupOrder: ['数学'] });
  store.dispose();
});

test('单个图标失败不阻塞快照', async () => {
  const { store } = makeStore({
    scan: async () => [{
      fileName: 'a.lnk', name: 'a', path: 'C:\\a.lnk', root: 'user',
      kind: 'shortcut', ext: '.lnk', hasGit: false, mtimeMs: 1, size: 1,
    }],
    categorizeAll: items => [{ name: '工具', items }],
    iconCache: { get: async () => { throw new Error('boom'); } },
  });
  await store.start();
  const snapshot = store.getSnapshot();
  assert.equal(snapshot.version, 1);
  assert.equal(snapshot.categories[0].items[0].icon, null);
  store.dispose();
});
