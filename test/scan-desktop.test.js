const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, mkdirSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { parseDesktopRegOutput, expandEnv, classifyEntry, mergeItems, scan } =
  require('../lib/scan-desktop.js');

test('parseDesktopRegOutput 从 reg query 输出中提取桌面路径', () => {
  const out = 'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders\r\n    Desktop    REG_EXPAND_SZ    D:\\Desktop\r\n';
  assert.equal(parseDesktopRegOutput(out), 'D:\\Desktop');
  assert.equal(parseDesktopRegOutput(''), null);
});

test('expandEnv 展开 %VAR%（大小写不敏感）', () => {
  assert.equal(expandEnv('%USERPROFILE%\\Desktop', { USERPROFILE: 'C:\\Users\\lenovo' }),
    'C:\\Users\\lenovo\\Desktop');
  assert.equal(expandEnv('%userprofile%\\Desktop', { USERPROFILE: 'C:\\Users\\lenovo' }),
    'C:\\Users\\lenovo\\Desktop');
});

test('classifyEntry 按扩展名分类', () => {
  assert.equal(classifyEntry('WeChat.lnk', false), 'shortcut');
  assert.equal(classifyEntry('geek.EXE', false), 'exe');
  assert.equal(classifyEntry('题目.docx', false), 'document');
  assert.equal(classifyEntry('s.HTML', false), 'document');
  assert.equal(classifyEntry('LinearAlgebra', true), 'directory');
  assert.equal(classifyEntry('奇怪文件', false), 'other');
});

test('mergeItems 同名去重，保留个人桌面（不区分大小写）', () => {
  const user = { fileName: 'WeChat.lnk', root: 'user' };
  const pub = { fileName: 'wechat.LNK', root: 'public' };
  assert.deepEqual(mergeItems([user, pub]), [user]);
});

test('scan 枚举目录、识别 .git、忽略 desktop.ini、缺失根不抛错', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsk-'));
  mkdirSync(join(dir, 'proj', '.git'), { recursive: true });
  writeFileSync(join(dir, 'a.txt'), 'x');
  writeFileSync(join(dir, 'desktop.ini'), '');
  const items = await scan([{ path: dir, root: 'user' }]);
  assert.deepEqual(items.map(i => i.fileName).sort(), ['a.txt', 'proj']);
  assert.equal(items.find(i => i.fileName === 'proj').hasGit, true);
  assert.equal(items.find(i => i.fileName === 'proj').kind, 'directory');
  assert.equal(items.find(i => i.fileName === 'a.txt').kind, 'document');
  assert.deepEqual(await scan([{ path: join(dir, 'missing'), root: 'user' }]), []);
});
