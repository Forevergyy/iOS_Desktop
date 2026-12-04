const { test } = require('node:test');
const assert = require('node:assert/strict');
const { searchMeta } = require('../lib/pinyin.js');

test('中文名称生成拼音首字母', () => {
  const meta = searchMeta('微信');
  assert.equal(meta.pinyin, 'wx');
  assert.equal(meta.initial, 'W');
});

test('英文名称可直接搜索', () => {
  const meta = searchMeta('VS Code');
  assert.equal(meta.pinyin.startsWith('vs'), true);
  assert.equal(meta.initial, 'V');
});

test('空名称归入 # 分组', () => {
  assert.deepEqual(searchMeta(''), { pinyin: '', initial: '#' });
});
