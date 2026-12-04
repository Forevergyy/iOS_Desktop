const CATEGORIES = ['网盘', '游戏', '数学', '学业', '项目', '工具', '文档', '杂物'];

const KEYWORDS = {
  网盘: ['onedrive', '百度网盘', '夸克', '网盘', 'baidunetdisk'],
  游戏: ['生化危机', '游戏', 'steam', '启动器'],
  数学: ['线性代数', '线代', '微积分', 'linear', 'calculus', 'math', '数学', '题目', '题库', '真题', 'problem'],
  学业: ['学业', '学习', '课程', '学分', '论文', '调查', '实践', '报告', '作业', '开题'],
  项目: ['work', 'files', '项目', 'notes', 'viewer', 'bank', 'markdown', 'pythonfiles', 'obsidian'],
};

function includesAny(name, words) {
  return words.some(word => name.includes(word));
}

function categorizeItem(item, overrides = {}) {
  const fileName = item.fileName || '';
  const name = item.name || fileName;
  const ov = overrides || {};
  if (CATEGORIES.includes(ov[fileName])) return ov[fileName];
  if (CATEGORIES.includes(ov[name])) return ov[name];

  const key = String(name).toLowerCase();
  if (includesAny(key, KEYWORDS.网盘)) return '网盘';
  if (includesAny(key, KEYWORDS.游戏)) return '游戏';
  if (includesAny(key, KEYWORDS.数学)) return '数学';
  if (includesAny(key, KEYWORDS.学业)) return '学业';
  if (item.hasGit === true || includesAny(key, KEYWORDS.项目)) return '项目';
  if (item.kind === 'shortcut' || item.kind === 'exe') return '工具';
  if (item.kind === 'document') return '文档';
  return '杂物';
}

function orderItems(groupName, items, orders) {
  const order = (orders && orders[groupName]) || [];
  const position = new Map(order.map((fileName, index) => [fileName, index]));
  return items.slice().sort((a, b) => {
    const pa = position.has(a.fileName) ? position.get(a.fileName) : Infinity;
    const pb = position.has(b.fileName) ? position.get(b.fileName) : Infinity;
    if (pa !== pb) return pa - pb;
    return String(a.name).localeCompare(String(b.name), 'zh-CN');
  });
}

function applyGroupOrder(groups, groupOrder) {
  if (!Array.isArray(groupOrder) || groupOrder.length === 0) return groups;
  const position = new Map(groupOrder.map((name, index) => [name, index]));
  return groups
    .map((group, index) => ({ group, index }))
    .sort((a, b) => {
      const pa = position.has(a.group.name) ? position.get(a.group.name) : Infinity;
      const pb = position.has(b.group.name) ? position.get(b.group.name) : Infinity;
      if (pa !== pb) return pa - pb;
      return a.index - b.index;
    })
    .map(entry => entry.group);
}

function categorizeAll(items, overrides = {}, customGroups = [], orders = {}, groupOrder = []) {
  const membership = new Map();
  const customBuckets = new Map();
  for (const group of customGroups || []) {
    if (!group || typeof group.name !== 'string') continue;
    customBuckets.set(group.name, []);
    for (const fileName of group.items || []) membership.set(fileName, group.name);
  }

  const buckets = new Map(CATEGORIES.map(name => [name, []]));
  for (const item of items) {
    const customName = membership.get(item.fileName);
    if (customName && customBuckets.has(customName)) {
      customBuckets.get(customName).push(item);
    } else {
      buckets.get(categorizeItem(item, overrides)).push(item);
    }
  }

  const result = CATEGORIES
    .filter(name => buckets.get(name).length > 0)
    .map(name => ({ name, items: orderItems(name, buckets.get(name), orders) }));
  for (const [name, groupItems] of customBuckets) {
    result.push({ name, items: orderItems(name, groupItems, orders) });
  }
  return applyGroupOrder(result, groupOrder);
}

module.exports = { CATEGORIES, categorizeItem, categorizeAll };
