const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, readFileSync, writeFileSync, existsSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const {
  defaultConfig, mergeConfig, loadOrCreateConfig, sanitizeCustomGroups, sanitizeOverrides,
  sanitizeOrders, sanitizeGroupOrder, sanitizeLabels,
  sanitizeSettings, sanitizeHidden, sanitizeGroupColors, sanitizeGroupEmoji,
} = require('../lib/config.js');

test('配置文件缺失时创建默认配置', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cfg-'));
  const file = join(dir, 'config.json');
  const config = loadOrCreateConfig(file);
  assert.deepEqual(config, defaultConfig());
  assert.equal(existsSync(file), true);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), defaultConfig());
});

test('配置文件损坏时重写默认值', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cfg-'));
  const file = join(dir, 'config.json');
  writeFileSync(file, '{bad json');
  assert.deepEqual(loadOrCreateConfig(file), defaultConfig());
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), defaultConfig());
});

test('自定义分组清洗：去空白、去重、拒绝与内置分类同名', () => {
  const groups = sanitizeCustomGroups([
    { name: '  常用  ', items: ['a.lnk', 'a.lnk', 3, ''] },
    { name: '数学', items: ['b'] },
    { name: '常用', items: ['c'] },
    { name: 42, items: [] },
  ]);
  assert.deepEqual(groups, [{ name: '常用', items: ['a.lnk'] }]);
});

test('overrides 清洗只保留内置分类值', () => {
  assert.deepEqual(
    sanitizeOverrides({ 'a.lnk': '数学', 'b.lnk': '不存在', c: 1 }),
    { 'a.lnk': '数学' },
  );
});

test('orders 清洗只保留字符串数组', () => {
  assert.deepEqual(
    sanitizeOrders({ 工具: ['a', 'a', 1], 数学: 'bad', '': ['x'] }),
    { 工具: ['a'] },
  );
});

test('旧配置迁移后补齐版本、设置、隐藏与分组外观', () => {
  const migrated = mergeConfig({ hotkey: 'Control+Shift+D', overrides: { a: '工具' } });
  assert.equal(migrated.version, 2);
  assert.deepEqual(migrated.settings, {
    showEmoji: true,
    largeIcons: false,
    monochromeIcons: false,
    animations: true,
    autostart: false,
  });
  assert.deepEqual(migrated.hidden, []);
  assert.deepEqual(migrated.groupColors, {});
  assert.deepEqual(migrated.groupEmoji, {});
});

test('settings / hidden / 分组颜色与 emoji 清洗', () => {
  assert.deepEqual(
    sanitizeSettings({ largeIcons: true, animations: 'bad' }),
    { showEmoji: true, largeIcons: true, monochromeIcons: false, animations: true, autostart: false },
  );
  assert.deepEqual(sanitizeHidden(['a', 'a', 1, '']), ['a']);
  assert.deepEqual(
    sanitizeGroupColors({ 数学: '#AABBCC', 工具: 'red', '': '#000000' }),
    { 数学: '#aabbcc' },
  );
  assert.deepEqual(sanitizeGroupEmoji({ 数学: '🧮', 工具: 42 }), { 数学: '🧮' });
});

test('groupOrder 清洗去重并保留字符串', () => {
  assert.deepEqual(sanitizeGroupOrder(['数学', '数学', 1, '', '工具']), ['数学', '工具']);
  assert.deepEqual(sanitizeGroupOrder('bad'), []);
});

test('labels 清洗：去空白、忽略同名与非字符串', () => {
  assert.deepEqual(
    sanitizeLabels({ 数学: '  数学课  ', 工具: '工具', 文档: 42, '': 'x' }),
    { 数学: '数学课' },
  );
});

test('有效配置被保留', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cfg-'));
  const file = join(dir, 'config.json');
  writeFileSync(file, JSON.stringify({ hotkey: 'Control+Shift+D', overrides: { a: '工具' } }));
  const config = loadOrCreateConfig(file);
  assert.equal(config.hotkey, 'Control+Shift+D');
  assert.deepEqual(config.overrides, { a: '工具' });
});
