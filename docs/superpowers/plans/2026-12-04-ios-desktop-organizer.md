# iOS 风格桌面整理器 · 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 构建一个召唤式全屏的 iOS 风格桌面整理器：Electron 托盘常驻，热键秒开，自动分组桌面图标，点击展开，全程只读。

**Architecture:** 主进程在 `app ready` 时创建常驻隐藏窗口，后台扫描两个桌面根并构建内存快照（含图标）；热键只做 `show()`，首帧直接渲染已有快照。`fs.watch` 防抖 300ms 后台重建快照并推送补丁，渲染进程按路径增量 patch DOM。动画只用 transform/opacity，动画期间关闭 backdrop-filter。

**Tech Stack:** Electron、Node v24.19.0、CommonJS、node:test、electron-builder（仅最终打包）。

**Spec:** `D:\dev\ios-desktop-organizer\docs\superpowers\specs\2026-12-04-ios-desktop-design.md`

## Global Constraints

- Windows 11；Node v24.19.0；npm 11.17.0。
- 渲染进程：`contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`，只通过 preload 的 `contextBridge` 暴露受限 API。
- 仅读桌面；写操作只允许 `userData/config.json` 与 `userData/icon-cache/`。
- 绝不移动、重命名、删除任何用户文件。
- 扫描 `D:\Desktop`（root: `user`）与 `C:\Users\Public\Desktop`（root: `public`）两个根；同名（忽略大小写）以 `user` 为准；忽略 `desktop.ini`、`thumbs.db`。
- 分类顺序固定：`网盘、游戏、数学、学业、项目、工具、文档、杂物`；空分类不显示。
- 默认热键 `Control+Alt+Space`。
- 性能硬指标：预热后热键→首帧 ≤100ms；进程启动后首次呼出 ≤300ms；动画 60fps，无 >16.7ms 长帧；动画期间禁用 backdrop-filter。
- 不需要管理员权限；不做开机自启。
- 测试命令 `npm test`（即 `node --test`）；界面文案为中文。

## Review Focus

1. **文件名含正则特殊字符**（`[ ] ( ) + .` 等）：分类规则必须用字面 `includes`，不得拼正则。→ Task 2 测试。
2. **个人/公共桌面同名且大小写不同**：必须去重并保留个人桌面版本。→ Task 1 测试。
3. **扫描时条目消失或根目录不可读**：跳过该条目/该根，保留其余结果，不抛错。→ Task 1 测试。
4. **点击瞬间文件已被删除或快捷方式损坏**：`shell.openPath` 返回错误字符串，界面收起且不崩溃。→ Task 6 手动检查。
5. **壁纸注册表缺失或壁纸文件被删**：回退深色渐变。→ Task 5 测试。
6. **呼出时快照尚未就绪/图标未加载**：先显示占位，不得白屏或闪烁。→ Task 6 手动检查。

---

### Task 1: 项目脚手架 + 桌面扫描

**Files:**
- Create: `package.json`、`.gitignore`、`lib/scan-desktop.js`、`test/scan-desktop.test.js`

**Interfaces:**
- `Item = { fileName, name, path, root, kind, ext, hasGit, mtimeMs, size }`
  - `kind`: `'directory' | 'shortcut' | 'exe' | 'document' | 'other'`
  - `name`: 文件去掉最后一个扩展名；目录与 `fileName` 相同
  - `root`: `'user' | 'public'`
- `parseDesktopRegOutput(stdout: string) -> string | null`
- `expandEnv(input: string, env = process.env) -> string`
- `classifyEntry(fileName: string, isDir: boolean) -> string`
- `mergeItems(items: Item[]) -> Item[]`（已带 root 的扁平列表；按小写 `fileName` 去重，保留先出现者）
- `scan(roots: Array<{path: string, root: 'user'|'public'}>) -> Promise<Item[]>`（内部按 root 顺序枚举后调用 `mergeItems`）
- `readDesktopRoots(env = process.env) -> Promise<Array<{path: string, root: 'user'|'public'}>>`（reg query 用户桌面 + `${PUBLIC}\\Desktop`；无效根直接省略）

- [ ] **Step 1: 初始化仓库与脚手架**

```bash
cd /d/dev/ios-desktop-organizer
git init
npm init -y
npm pkg set name=ios-desktop-organizer main=main.js private=true
npm pkg set scripts.test="node --test" scripts.start="electron ."
printf 'node_modules/\ndist/\n*.log\n' > .gitignore
git add -A
git commit -m "chore: 初始化项目与设计稿"
```

- [ ] **Step 2: 写失败测试 `test/scan-desktop.test.js`**

```js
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
```

- [ ] **Step 3: 运行测试确认失败**

Run: `npm test`
Expected: FAIL，`Cannot find module '../lib/scan-desktop.js'`

- [ ] **Step 4: 实现 `lib/scan-desktop.js`**

要点：`child_process.execFile('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders', '/v', 'Desktop'])` 取用户桌面，解析后 `expandEnv`；公共桌面为 `${process.env.PUBLIC}\\Desktop`。枚举用 `fs.promises.readdir(..., { withFileTypes: true })`，逐条 `stat` 放在 try/catch 中（失败跳过）；目录用 `existsSync(join(path, '.git'))` 判断 `hasGit`；忽略名称为 `desktop.ini` / `thumbs.db`（不区分大小写）。`document` 扩展名集合：`.doc .docx .pdf .ppt .pptx .txt .md .html .htm .xls .xlsx .csv`。

- [ ] **Step 5: 运行测试确认通过**

Run: `npm test`
Expected: 5 passing

- [ ] **Step 6: 提交**

```bash
git add lib/scan-desktop.js test/scan-desktop.test.js package.json .gitignore
git commit -m "feat: 桌面扫描、去重与条目分类"
```

---

### Task 2: 自动分组规则

**Files:**
- Create: `lib/categorize.js`、`test/categorize.test.js`

**Interfaces:**
- Consumes: `Item`（Task 1）。
- `CATEGORIES = ['网盘','游戏','数学','学业','项目','工具','文档','杂物']`
- `categorizeItem(item: Item, overrides = {}) -> string`
  - `overrides` 以 `fileName` 或 `name` 为键，优先级最高。
- `categorizeAll(items: Item[], overrides = {}) -> Array<{name: string, items: Item[]}>`
  - 按 `CATEGORIES` 顺序输出，只保留非空；组内按 `name.localeCompare(b, 'zh-CN')` 排序；同一 item 只出现一次。

- [ ] **Step 1: 写失败测试 `test/categorize.test.js`**

```js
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
  assert.equal(categorizeItem(mk('题目.docx', { kind: 'document' })), '文档');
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
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npm test`
Expected: FAIL，`Cannot find module '../lib/categorize.js'`

- [ ] **Step 3: 实现 `lib/categorize.js`**

关键字（全部小写后用 `name.includes` 字面匹配，中英文混合）：

- 网盘：`onedrive, 百度网盘, 夸克, 网盘, baidunetdisk`
- 游戏：`生化危机, 游戏, steam, 启动器`
- 数学：`线性代数, 线代, 微积分, linear, calculus, math, 数学, 题目, 题库, 真题, problem`
- 学业：`学业, 学习, 课程, 学分, 论文, 调查, 实践, 报告, 作业, 开题`
- 项目：`hasGit` 为真，或名称含 `work, files, 项目, notes, viewer, bank, markdown, pythonfiles, obsidian`
- 工具：`kind` 为 `shortcut` 或 `exe`
- 文档：`kind === 'document'`
- 其余：杂物

`categorizeAll` 遍历 `CATEGORIES` 过滤，空组丢弃。

- [ ] **Step 4: 运行测试确认通过**

Run: `npm test`
Expected: 12 passing（含 Task 1 的 5 个）

- [ ] **Step 5: 提交**

```bash
git add lib/categorize.js test/categorize.test.js
git commit -m "feat: 自动分组规则与优先级"
```

---

### Task 3: 图标缓存

**Files:**
- Create: `lib/icons.js`、`test/icons.test.js`

**Interfaces:**
- `class IconCache { constructor({ cacheDir, getIcon }) }`
  - `getIcon(path: string) -> Promise<string|null>` 返回 dataURL 或 null。
  - `keyFor(item) -> string`：`sha1(item.path + '|' + item.mtimeMs + '|' + item.size)`。
  - `async get(item) -> Promise<string|null>`：内存缓存命中 → 磁盘 `<key>.txt` 命中 → 调 `getIcon` 并写盘；`getIcon` 抛错返回 null 且不缓存。
- 供 Task 4/5 使用。

- [ ] **Step 1: 写失败测试 `test/icons.test.js`**

```js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { IconCache } = require('../lib/icons.js');

const item = (p, mtimeMs = 1, size = 2) => ({ path: p, mtimeMs, size });

test('首次提取后命中缓存，不重复调用 getIcon', async () => {
  let calls = 0;
  const cache = new IconCache({
    cacheDir: mkdtempSync(join(tmpdir(), 'icon-')),
    getIcon: async () => { calls++; return 'data:image/png;base64,AAA'; },
  });
  const it = item('C:\\a.lnk');
  assert.equal(await cache.get(it), 'data:image/png;base64,AAA');
  assert.equal(await cache.get(it), 'data:image/png;base64,AAA');
  assert.equal(calls, 1);
});

test('mtime/size 变化使缓存失效', async () => {
  let calls = 0;
  const cache = new IconCache({
    cacheDir: mkdtempSync(join(tmpdir(), 'icon-')),
    getIcon: async () => { calls++; return 'data:image/png;base64,AAA'; },
  });
  await cache.get(item('C:\\a.lnk', 1));
  await cache.get(item('C:\\a.lnk', 2));
  assert.equal(calls, 2);
});

test('getIcon 失败返回 null 且不缓存', async () => {
  let calls = 0;
  const cache = new IconCache({
    cacheDir: mkdtempSync(join(tmpdir(), 'icon-')),
    getIcon: async () => { calls++; throw new Error('boom'); },
  });
  assert.equal(await cache.get(item('C:\\b.lnk')), null);
  assert.equal(await cache.get(item('C:\\b.lnk')), null);
  assert.equal(calls, 2);
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npm test`
Expected: FAIL，`Cannot find module '../lib/icons.js'`

- [ ] **Step 3: 实现 `lib/icons.js`**

`node:crypto` 做 sha1；磁盘用 `fs.promises.writeFile`/`readFile`，写盘失败静默忽略；内存用 `Map` 存 key→dataURL。

- [ ] **Step 4: 运行测试确认通过**

Run: `npm test`
Expected: 15 passing

- [ ] **Step 5: 提交**

```bash
git add lib/icons.js test/icons.test.js
git commit -m "feat: 图标提取缓存（内存+磁盘）"
```

---

### Task 4: 内存快照与文件监听（唤醒速度核心）

**Files:**
- Create: `lib/store.js`、`test/store.test.js`

**Interfaces:**
- `class DesktopStore extends EventEmitter { constructor({ roots, scan, categorizeAll, iconCache, config, watchFactory, debounceMs = 300 }) }`
  - `roots: Array<{path, root}>`，用于建立 `fs.watch`。
  - 为每个 item 增加 `icon: string|null` 字段（`IconCache.get` 的结果）。
  - `async start() -> void`：首次扫描 + 分组 + 图标（`Promise.all` 并发），设置 `snapshot`，再启动监听。
  - `getSnapshot() -> { version: number, items: Item[], categories: Array<{name, items}> }`（同步，永远返回上一版快照）。
  - `async refresh() -> void`：重新扫描；失败时保留旧快照并 `emit('scan-error', err)`，**不抛出**（事件名不能叫 `'error'`，否则无监听时会崩溃）。成功时 `version++` 并 `emit('update', snapshot)`。
  - `dispose() -> void`：关闭 watchers、清除防抖定时器。
  - `watchFactory(rootPath, onChange) -> { close() }`，默认 `fs.watch(rootPath, onChange)`；测试注入 fake。
  - 监听回调只重置 300ms 定时器，到点调用一次 `refresh()`。

- [ ] **Step 1: 写失败测试 `test/store.test.js`**

```js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DesktopStore } = require('../lib/store.js');

function makeStore(overrides = {}) {
  const watchers = [];
  const store = new DesktopStore({
    roots: [
      { path: 'D:\\Desktop', root: 'user' },
      { path: 'C:\\Users\\Public\\Desktop', root: 'public' },
    ],
    scan: async () => [],
    categorizeAll: () => [],
    iconCache: { get: async () => null },
    config: {},
    watchFactory: (root, cb) => { watchers.push({ root, cb }); return { close() {} }; },
    ...overrides,
  });
  return { store, watchers };
}

test('start 后快照可用且监听两个桌面根', async () => {
  const { store, watchers } = makeStore();
  await store.start();
  assert.equal(store.getSnapshot().version, 1);
  assert.equal(watchers.length, 2);
  store.dispose();
});

test('watch 变化防抖 300ms 后只重建一次快照', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let scans = 0;
  const { store, watchers } = makeStore({ scan: async () => { scans++; return []; } });
  await store.start();
  const updated = new Promise(resolve => store.once('update', resolve));
  watchers[0].cb(); watchers[0].cb(); watchers[1].cb();
  t.mock.timers.tick(299);
  assert.equal(scans, 1);
  t.mock.timers.tick(1);
  const snap = await updated;
  assert.equal(snap.version, 2);
  assert.equal(scans, 2);
  store.dispose();
});

test('refresh 失败时保留旧快照且不抛出', async () => {
  let call = 0;
  const { store } = makeStore({
    scan: async () => { call++; if (call > 1) throw new Error('boom'); return []; },
  });
  await store.start();
  await store.refresh();
  assert.equal(store.getSnapshot().version, 1);
  store.dispose();
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npm test`
Expected: FAIL，`Cannot find module '../lib/store.js'`

- [ ] **Step 3: 实现 `lib/store.js`**

要点：`start()` 只扫描一次；`_build()` 依次 `scan` → `categorizeAll` → 用 `iconCache.get` 并发补图标（`item.icon`）；图标失败保留 `null`，不阻塞快照。`refresh()` 内 try/catch。`dispose()` 幂等。watchers 对缺失根不要抛错（`try { fs.watch(...) } catch {}`）。

- [ ] **Step 4: 运行测试确认通过**

Run: `npm test`
Expected: 18 passing

- [ ] **Step 5: 提交**

```bash
git add lib/store.js test/store.test.js
git commit -m "feat: 内存快照与防抖文件监听"
```

---

### Task 5: Electron 主进程、preload、壁纸与配置

**Files:**
- Create: `main.js`、`preload.js`、`lib/wallpaper.js`、`lib/config.js`、`test/wallpaper.test.js`

**Interfaces:**
- `parseWallpaperRegOutput(stdout) -> string|null`
- `wallpaperDataUrl(filePath) -> Promise<string|null>`（读文件转 dataURL；失败 null）
- `defaultConfig() -> { hotkey: 'Control+Alt+Space', overrides: {} }`
- `mergeConfig(raw) -> config`（无效/缺字段时补默认）
- IPC：`organizer:data`（invoke → `{ wallpaperDataUrl, snapshot }`）、`organizer:open`（invoke `path` → `'' | 错误信息`）、`organizer:hide`（invoke）；主进程推送 `organizer:update`（payload 同上）。
- `preload.js` 暴露 `window.organizer = { getData(), openItem(path), hide(), onUpdate(cb) }`。

- [ ] **Step 1: 写失败测试 `test/wallpaper.test.js`**

```js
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
  assert.deepEqual(mergeConfig(null), defaultConfig());
  assert.deepEqual(mergeConfig({ hotkey: 123 }), { hotkey: 'Control+Alt+Space', overrides: {} });
  assert.deepEqual(mergeConfig({ hotkey: 'Control+Shift+D', overrides: { a: '工具' } }),
    { hotkey: 'Control+Shift+D', overrides: { a: '工具' } });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npm test`
Expected: FAIL，`Cannot find module '../lib/wallpaper.js'`

- [ ] **Step 3: 实现 `lib/wallpaper.js` 与 `lib/config.js`**

`wallpaperDataUrl`：`readFile` → `data:image/...;base64,...`，按扩展名给 mime，失败返回 null。`config.js` 的 `mergeConfig` 对非对象输入返回默认值，`hotkey` 非字符串时回退。

- [ ] **Step 4: 运行测试确认通过**

Run: `npm test`
Expected: 21 passing

- [ ] **Step 5: 实现 `main.js` 与 `preload.js`**

`main.js` 要点：

- `app.requestSingleInstanceLock()`；拿不到锁直接退出。
- `app.whenReady()` 后：创建隐藏 `BrowserWindow`（`show:false, frame:false, resizable:false, movable:false, skipTaskbar:true, alwaysOnTop:true, backgroundColor:'#000000'`, `webPreferences:{ preload, contextIsolation:true, nodeIntegration:false, sandbox:true }`），`loadFile('renderer/index.html')`，**不 show**。
- `const roots = await readDesktopRoots()`；创建 `DesktopStore`（`roots`、`scan`、`categorizeAll`、`IconCache`、配置），`await store.start()`；`store.on('update', snap => win.webContents.send('organizer:update', { wallpaperDataUrl, snapshot: snap }))`。
- 壁纸在启动时算一次 `wallpaperDataUrl`；失败为 null（渲染进程用渐变）。
- `globalShortcut.register(config.hotkey, toggle)`；注册失败在控制台警告，托盘菜单仍可呼出。
- `toggle()`：记录 `t0=performance.now()`；若隐藏则 `win.setBounds(screen.getPrimaryDisplay().bounds)`、`win.show()`、`win.focus()`、`win.webContents.send('organizer:show')`、打印 `[perf] show <ms>`；若可见则 `win.hide()`。
- `win.on('blur', () => win.hide())`。
- IPC `organizer:data` 返回 `{ wallpaperDataUrl, snapshot: store.getSnapshot() }`。
- IPC `organizer:open`：先 `win.hide()`，再 `shell.openPath(p)`，返回错误字符串（`''` 表示成功）。
- IPC `organizer:hide`：`win.hide()`。
- 托盘：菜单项 `显示`、`重新分组`（`store.refresh()`）、`退出`；托盘图标用 `await app.getFileIcon(process.execPath, { size: 'small' })`。
- `process.env.ORG_DEV` 存在时打开 DevTools。

`preload.js`：`contextBridge.exposeInMainWorld('organizer', { getData: () => ipcRenderer.invoke('organizer:data'), openItem: p => ipcRenderer.invoke('organizer:open', p), hide: () => ipcRenderer.invoke('organizer:hide'), onUpdate: cb => ipcRenderer.on('organizer:update', (_e, payload) => cb(payload)) })`。

- [ ] **Step 6: 安装 Electron 并手动冒烟**

```bash
npm i -D electron
npm start
```

Expected：托盘出现；`Ctrl+Alt+Space` 弹出纯黑全屏窗口（此时渲染页面尚未实现，属正常）；再按一次或 Esc 无关，失焦自动隐藏；控制台有 `[perf] show …ms`。

- [ ] **Step 7: 提交**

```bash
git add main.js preload.js lib/wallpaper.js lib/config.js test/wallpaper.test.js package.json package-lock.json
git commit -m "feat: 主进程、托盘、热键、壁纸与配置"
```

---

### Task 6: 渲染界面（主屏、展开、增量更新）

**Files:**
- Create: `renderer/index.html`、`renderer/style.css`、`renderer/app.js`

**Interfaces:**
- Consumes：`window.organizer.getData()` → `{ wallpaperDataUrl, snapshot }`；`window.organizer.onUpdate(payload)`；`window.organizer.openItem(path)`；`window.organizer.hide()`。
- Payload：`{ wallpaperDataUrl: string|null, snapshot: { version, categories: [{ name, items: [{ fileName, name, path, kind, ext, icon }] }] } }`。

**要求（实现细节留给实现者，但必须满足）：**

1. 收到数据后设置静态壁纸背景（`wallpaperDataUrl` 为 null 时用深色渐变）；一次性建 DOM，按 `item.path` 作 key，后续 `onUpdate` 做增量 patch（只增删改变化的节点，不整页重建）。
2. 每张分类卡片：半透明圆角块，内部 3×3 微型图标（取该组前 9 个有 `icon` 的条目），下方类别名 + 数量；`icon` 为 null 时显示首字占位（`item.name[0]`）。
3. 点击卡片展开：动画从卡片位置放大到中央，240ms；展开视图为图标网格；点击图标调用 `openItem`；点展开层外空白或 Esc 返回主屏；主屏 Esc 调用 `hide()`。
4. 动画期间给 `<body>` 加 `.animating`，CSS 里 `.animating .card, .animating .expanded { backdrop-filter: none; }`；动画结束移除。只对 transform/opacity 做动画。
5. 顶部显示时间与日期，每分钟刷新；窗口隐藏时不跑高频定时器。
6. 中文文案；图标名称过长用省略号。

- [ ] **Step 1: 写 `renderer/index.html` 骨架**（`<body><div id="app"></div><script src="app.js"></script></body>` + 引入 `style.css`）
- [ ] **Step 2: 写 `renderer/style.css`**（深色、圆角、半透明、`.animating` 规则、占位样式）
- [ ] **Step 3: 写 `renderer/app.js`**（数据获取、渲染、patch、展开/收起、Esc、时钟）
- [ ] **Step 4: 手动验证**

```bash
npm start
```

逐项检查：
- 按 `Ctrl+Alt+Space` 立即看到分级卡片（先出占位再补图标，不允许白屏）。
- 卡片 3×3 预览正确；空分类不出现；72 项都在。
- 点卡片展开动画顺滑；点微信/VS Code 能打开且启动器自动收起。
- 点文件夹在资源管理器打开。
- Esc 从展开回主屏、再按退出；Alt+Tab 失焦自动收起。
- 按 Review Focus 4：打开前先在桌面删掉一个快捷方式再点它，界面收起且不报错。

- [ ] **Step 5: 性能验证**

用 DevTools Performance 录制一次「呼出 → 展开 → 收起」：不得出现 >16.7ms 的长帧；`[perf] show` 日志在预热后 ≤100ms。不合格就回到第 2/3 步优化（常见原因：整页重建、动画期间 backdrop-filter、同步取图标）。

- [ ] **Step 6: 提交**

```bash
git add renderer/
git commit -m "feat: iOS 风主屏、展开动画与增量渲染"
```

---

### Task 7: 打包、README 与整体验收

**Files:**
- Modify: `package.json`
- Create: `README.md`

- [ ] **Step 1: 配置打包**

```bash
npm i -D electron-builder
npm pkg set scripts.dist="electron-builder --win portable"
```

`package.json` 增加：

```json
"build": {
  "appId": "com.lenovo.iosdesktop",
  "productName": "iOS桌面",
  "directories": { "output": "dist" },
  "files": ["main.js", "preload.js", "renderer/**", "lib/**", "package.json"],
  "win": { "target": ["portable"] }
}
```

- [ ] **Step 2: 打包并验证**

Run: `npm run dist`
Expected：`dist/` 下生成免安装 exe；双击运行，托盘出现，热键可用；全程无管理员权限提示。

- [ ] **Step 3: 写 `README.md`**

包含：做什么、热键、`npm start` 开发、`npm run dist` 打包、配置文件位置（`%APPDATA%\ios-desktop-organizer\config.json`）与 `overrides` 示例、如何卸载（删程序 + 删配置目录）、承诺不改动文件。

- [ ] **Step 4: 按设计稿验收标准 1–10 逐条走查并记录结果**（含 Task 6 的性能验证）。
- [ ] **Step 5: 提交**

```bash
git add package.json README.md docs/
git commit -m "chore: 打包配置、文档与验收记录"
```

---

## 性能回溯（任何一步变慢时先查这里）

- 呼出慢 → 是否在 show 路径上做了扫描/图标提取；快照是否真的常驻内存。
- 第一帧白 → 渲染进程是否在窗口隐藏时就渲染了快照；数据是否等 IPC 回来才建 DOM。
- 动画掉帧 → 是否整页重建；是否有 backdrop-filter 在动画期间生效；是否动画了 width/height/top/left。
- 展开卡顿 → 是否一次性渲染了全部大图标（72 项）；是否对每张卡重复取图标。
