const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildAllowedSet, isAllowedPath } = require('../lib/open-guard.js');

const snapshot = {
  items: [
    { path: 'D:\\Desktop\\微信.lnk' },
    { path: 'D:\\Desktop\\学业' },
  ],
};

test('允许快照里的绝对路径（Windows 大小写不敏感）', () => {
  const allowed = buildAllowedSet(snapshot);
  assert.equal(isAllowedPath(allowed, 'D:\\Desktop\\微信.lnk'), true);
  assert.equal(isAllowedPath(allowed, 'd:\\desktop\\微信.LNK'), true);
});

test('拒绝快照之外的路径与非法输入', () => {
  const allowed = buildAllowedSet(snapshot);
  assert.equal(isAllowedPath(allowed, 'C:\\Windows\\System32\\cmd.exe'), false);
  assert.equal(isAllowedPath(allowed, '\\\\server\\share\\x.exe'), false);
  assert.equal(isAllowedPath(allowed, 'https://evil.example'), false);
  assert.equal(isAllowedPath(allowed, ''), false);
  assert.equal(isAllowedPath(allowed, null), false);
  assert.equal(isAllowedPath(allowed, 42), false);
});
