const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseWallpaperRegOutput, wallpaperDataUrl } = require('../lib/wallpaper.js');

test('parseWallpaperRegOutput 解析 REG_SZ 壁纸路径', () => {
  const out = 'HKEY_CURRENT_USER\\Control Panel\\Desktop\r\n    Wallpaper    REG_SZ    C:\\Users\\lenovo\\wall.jpg\r\n';
  assert.equal(parseWallpaperRegOutput(out), 'C:\\Users\\lenovo\\wall.jpg');
  assert.equal(parseWallpaperRegOutput(''), null);
});

test('壁纸文件缺失返回 null', async () => {
  assert.equal(await wallpaperDataUrl('Z:\\nope\\missing.jpg'), null);
});

const { defaultConfig, mergeConfig } = require('../lib/config.js');

test('mergeConfig 无效输入回退默认值', () => {
  const defaults = defaultConfig();
  assert.deepEqual(mergeConfig(null), defaults);
  const fallback = mergeConfig({ hotkey: 123 });
  assert.equal(fallback.hotkey, defaults.hotkey);
  assert.deepEqual(fallback.overrides, {});
  const custom = mergeConfig({ hotkey: 'Control+Shift+D', overrides: { a: '工具' } });
  assert.equal(custom.hotkey, 'Control+Shift+D');
  assert.deepEqual(custom.overrides, { a: '工具' });
});
