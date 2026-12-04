const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ShellIconExtractor } = require('../lib/shell-icons.js');

test('同一批请求合并为一次提取，重复路径只请求一次', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const calls = [];
  const extractor = new ShellIconExtractor({
    scriptPath: 'x.ps1',
    batchDelayMs: 80,
    runScript: async paths => {
      calls.push(paths);
      return Object.fromEntries(paths.map(p => [p, 'QUJD']));
    },
  });
  const a1 = extractor.get('C:\\a.lnk');
  const a2 = extractor.get('C:\\a.lnk');
  const b = extractor.get('C:\\b');
  t.mock.timers.tick(80);
  const [ra1, ra2, rb] = await Promise.all([a1, a2, b]);
  assert.deepEqual(calls, [['C:\\a.lnk', 'C:\\b']]);
  assert.equal(ra1, 'data:image/png;base64,QUJD');
  assert.equal(ra2, ra1);
  assert.equal(rb, ra1);
});

test('提取失败返回 null', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const extractor = new ShellIconExtractor({
    scriptPath: 'x.ps1',
    batchDelayMs: 10,
    runScript: async () => { throw new Error('boom'); },
  });
  const pending = extractor.get('C:\\x');
  t.mock.timers.tick(10);
  assert.equal(await pending, null);
});

test('缺少图标的条目返回 null', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const extractor = new ShellIconExtractor({
    scriptPath: 'x.ps1',
    batchDelayMs: 10,
    runScript: async () => ({}),
  });
  const pending = extractor.get('C:\\x');
  t.mock.timers.tick(10);
  assert.equal(await pending, null);
});
