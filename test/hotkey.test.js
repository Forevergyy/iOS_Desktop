const { test } = require('node:test');
const assert = require('node:assert/strict');
const { registerWithFallback } = require('../lib/hotkey.js');

test('首选可用时直接用首选', () => {
  const tried = [];
  const used = registerWithFallback(accelerator => {
    tried.push(accelerator);
    return true;
  }, 'A', 'B');
  assert.equal(used, 'A');
  assert.deepEqual(tried, ['A']);
});

test('首选抛错时回退到默认热键', () => {
  const used = registerWithFallback(accelerator => {
    if (accelerator === 'Bad') throw new Error('bad accelerator');
    return true;
  }, 'Bad', 'Good');
  assert.equal(used, 'Good');
});

test('首选返回 false 时回退，全部失败返回 null', () => {
  assert.equal(registerWithFallback(() => false, 'A', 'B'), null);
});
