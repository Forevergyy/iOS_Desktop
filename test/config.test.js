const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, readFileSync, writeFileSync, existsSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { defaultConfig, loadOrCreateConfig } = require('../lib/config.js');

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

test('有效配置被保留', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cfg-'));
  const file = join(dir, 'config.json');
  writeFileSync(file, JSON.stringify({ hotkey: 'Control+Shift+D', overrides: { a: '工具' } }));
  const config = loadOrCreateConfig(file);
  assert.equal(config.hotkey, 'Control+Shift+D');
  assert.deepEqual(config.overrides, { a: '工具' });
});
