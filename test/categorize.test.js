const { test } = require('node:test');
const assert = require('node:assert/strict');
const { CATEGORIES, categorizeItem, categorizeAll } = require('../lib/categorize.js');

const mk = (fileName, extra = {}) => ({
  fileName, name: fileName.replace(/\.[^.]+$/, ''), path: 'C:\\x\\' + fileName,
  root: 'user', kind: 'other', ext: '', hasGit: false, mtimeMs: 0, size: 0, ...extra,
});

test('八类规则逐一命中', () => {
  assert.equal(categorizeItem(mk('OneDrive')), '网盘');
  assert.equal(categorizeItem(mk('生化危机9.lnk', { kind: 'shortcut' })), '游戏');
  assert.equal(categorizeItem(mk('微积分作业')), '数学');
  assert.equal(categorizeItem(mk('学业')), '学业');
  assert.equal(categorizeItem(mk('ccwork', { kind: 'directory' })), '项目');
  assert.equal(categorizeItem(mk('WeChat.lnk', { kind: 'shortcut' })), '工具');
  // 题目 是数学关键词且数学规则先于文档规则（以设计稿为准）
  assert.equal(categorizeItem(mk('题目.docx', { kind: 'document' })), '数学');
  assert.equal(categorizeItem(mk('La_tmp', { kind: 'directory' })), '杂物');
});

test('规则按优先级命中', () => {
  assert.equal(categorizeItem(mk('微积分作业')), '数学');      // 数学先于学业
  assert.equal(categorizeItem(mk('linear-notes', { hasGit: true, kind: 'directory' })), '数学');
});

test('含 .git 的目录归“项目”', () => {
  assert.equal(categorizeItem(mk('随便一个仓库', { kind: 'directory', hasGit: true })), '项目');
});

test('overrides 优先级最高', () => {
  assert.equal(categorizeItem(mk('微积分作业'), { '微积分作业': '学业' }), '学业');
});

test('名称里的正则特殊字符按字面匹配', () => {
  assert.equal(categorizeItem(mk('C++教程[1].zip')), '杂物');
  assert.equal(categorizeItem(mk('（2）草稿+备份')), '杂物');
});

test('categorizeAll 固定顺序、空分类省略、组内排序、无重复', () => {
  const items = [mk('QQ.lnk', { kind: 'shortcut' }), mk('WeChat.lnk', { kind: 'shortcut' }), mk('数学')];
  const groups = categorizeAll(items);
  assert.deepEqual(groups.map(g => g.name), ['数学', '工具']);
  assert.deepEqual(groups[1].items.map(i => i.fileName), ['QQ.lnk', 'WeChat.lnk']);
  assert.equal(groups.flatMap(g => g.items).length, 3);
});

test('CATEGORIES 顺序固定', () => {
  assert.deepEqual(CATEGORIES, ['网盘', '游戏', '数学', '学业', '项目', '工具', '文档', '杂物']);
});

test('自定义分组优先于规则，成员从自动分类中移除', () => {
  const items = [mk('微积分作业'), mk('WeChat.lnk', { kind: 'shortcut' })];
  const groups = categorizeAll(items, {}, [{ name: '我的常用', items: ['WeChat.lnk'] }]);
  assert.deepEqual(groups.map(g => g.name), ['数学', '我的常用']);
  assert.deepEqual(groups[0].items.map(i => i.fileName), ['微积分作业']);
  assert.deepEqual(groups[1].items.map(i => i.fileName), ['WeChat.lnk']);
});

test('空的自定义分组保留并排在自动分类之后', () => {
  const groups = categorizeAll([mk('微积分作业')], {}, [{ name: '空组', items: [] }]);
  assert.deepEqual(groups.map(g => g.name), ['数学', '空组']);
  assert.equal(groups[1].items.length, 0);
});

test('按 orders 自定义排序，未列入的按名称排在后面', () => {
  const items = [
    mk('A.lnk', { kind: 'shortcut' }),
    mk('B.lnk', { kind: 'shortcut' }),
    mk('C.lnk', { kind: 'shortcut' }),
  ];
  const groups = categorizeAll(items, {}, [], { 工具: ['C.lnk', 'A.lnk'] });
  assert.deepEqual(groups[0].items.map(item => item.fileName), ['C.lnk', 'A.lnk', 'B.lnk']);
});

test('groupOrder 控制分组顺序，未列入的保持默认顺序', () => {
  const items = [
    mk('数学'),
    mk('WeChat.lnk', { kind: 'shortcut' }),
    mk('说明.docx', { kind: 'document' }),
  ];
  const groups = categorizeAll(items, {}, [], {}, ['工具', '数学']);
  assert.deepEqual(groups.map(group => group.name), ['工具', '数学', '文档']);
});
