const BOOT_AT = Date.now();
const {
  app, BrowserWindow, Tray, Menu, globalShortcut, ipcMain, shell, screen, nativeImage, clipboard,
} = require('electron');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { scan, readDesktopRoots, expandEnv } = require('./lib/scan-desktop');
const { categorizeAll, CATEGORIES } = require('./lib/categorize');
const { IconCache } = require('./lib/icons');
const { ShellIconExtractor } = require('./lib/shell-icons');
const { DesktopStore } = require('./lib/store');
const {
  defaultConfig, loadOrCreateConfig, writeConfig, sanitizeCustomGroups,
  sanitizeOverrides, sanitizeOrders, sanitizeGroupOrder, sanitizeLabels,
  sanitizeSettings, sanitizeHidden, sanitizeGroupColors, sanitizeGroupEmoji,
  DEFAULT_HOTKEY,
} = require('./lib/config');
const { registerWithFallback } = require('./lib/hotkey');
const { parseWallpaperRegOutput, readWallpaperPath, wallpaperDataUrl } = require('./lib/wallpaper');
const { buildAllowedSet, isAllowedPath } = require('./lib/open-guard');

let win = null;
let tray = null;
let store = null;
let config = defaultConfig();
let wallpaperCache = { path: '', mtimeMs: 0, dataUrl: null };
let activeHotkey = null;
let quitting = false;
let nativeApi;

function getNativeApi() {
  if (nativeApi !== undefined) return nativeApi;
  try {
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    nativeApi = {
      setWindowPos: user32.func('bool __stdcall SetWindowPos(intptr_t hWnd, intptr_t hWndInsertAfter, int X, int Y, int cx, int cy, uint32_t uFlags)'),
      allowSetForegroundWindow: user32.func('bool __stdcall AllowSetForegroundWindow(int32_t dwProcessId)'),
    };
    console.log('[native] koffi ready');
  } catch (error) {
    console.error('[native] koffi unavailable:', error && error.message);
    nativeApi = null;
  }
  return nativeApi;
}

function configPath() {
  return path.join(app.getPath('userData'), 'config.json');
}

function snapshotPath() {
  return path.join(app.getPath('userData'), 'snapshot.json');
}

function loadCachedSnapshot() {
  try {
    const snapshot = JSON.parse(fs.readFileSync(snapshotPath(), 'utf8'));
    return snapshot && Array.isArray(snapshot.items) ? snapshot : null;
  } catch {
    return null;
  }
}

function saveSnapshot(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.items) || snapshot.items.length === 0) return;
  try {
    const file = snapshotPath();
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(snapshot), 'utf8');
    fs.renameSync(`${file}.tmp`, file);
  } catch {
    // 缓存写失败不影响使用
  }
}

function isAppFrame(event) {
  const url = event && event.senderFrame ? event.senderFrame.url : '';
  return String(url).startsWith('file:');
}

async function getWallpaperData() {
  try {
    const raw = parseWallpaperRegOutput(await readWallpaperPath()) || '';
    const filePath = expandEnv(raw, process.env);
    if (!filePath) return null;
    const stat = await fsp.stat(filePath);
    if (wallpaperCache.path === filePath && wallpaperCache.mtimeMs === stat.mtimeMs) {
      return wallpaperCache.dataUrl;
    }
    const dataUrl = await wallpaperDataUrl(filePath);
    wallpaperCache = { path: filePath, mtimeMs: stat.mtimeMs, dataUrl };
    return dataUrl;
  } catch {
    return null;
  }
}

function applyAutostart(enabled) {
  try {
    app.setLoginItemSettings({ openAtLogin: Boolean(enabled), path: process.execPath });
  } catch {
    // 不支持登录项时忽略
  }
}

function appendCrash(kind, error) {
  try {
    const file = path.join(app.getPath('userData'), 'crash.log');
    const detail = error && error.stack ? error.stack : String(error);
    fs.appendFileSync(file, `${new Date().toISOString()} [${kind}] ${detail}\n`, 'utf8');
  } catch {
    // 日志写失败忽略
  }
}

function createWindow() {
  const { bounds } = screen.getPrimaryDisplay();
  win = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    show: false,
    frame: false,
    resizable: false,
    movable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    backgroundColor: '#000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  // 失焦不隐藏：把桌面留在应用窗口后面，像真正的桌面一样
  // 托盘程序：关闭窗口时只收起，不销毁
  win.on('close', event => {
    if (quitting) return;
    event.preventDefault();
    hideOrganizer();
  });
  win.on('closed', () => {
    win = null;
  });
  return win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

function showOrganizer() {
  if (!win || win.isDestroyed()) return;
  const started = performance.now();
  win.setAlwaysOnTop(true);
  win.setBounds(screen.getPrimaryDisplay().bounds);
  win.show();
  win.focus();
  win.webContents.send('organizer:show');
  console.log(`[perf] show ${(performance.now() - started).toFixed(1)}ms`);
}

function hideOrganizer() {
  if (win && !win.isDestroyed() && win.isVisible()) win.hide();
}

// 把启动器压到普通窗口栈底，让随后打开的应用盖在 iOS 桌面上。
function sendWindowToBottom() {
  if (!win || win.isDestroyed()) return;
  try {
    const handle = win.getNativeWindowHandle();
    const hwnd = handle.length >= 8
      ? handle.readBigUInt64LE(0)
      : BigInt(handle.readUInt32LE(0));
    const api = getNativeApi();
    if (api) {
      // HWND_BOTTOM = 1；NOMOVE | NOSIZE | NOACTIVATE = 0x13
      api.setWindowPos(Number(hwnd), 1, 0, 0, 0, 0, 0x13);
      return;
    }
    const script = [
      'Add-Type -TypeDefinition \'using System; using System.Runtime.InteropServices; public static class ZOrder { [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr after, int x, int y, int cx, int cy, uint flags); }\'',
      `[void][ZOrder]::SetWindowPos([IntPtr]::new([Int64]${hwnd.toString()}), [IntPtr]::new(1), 0, 0, 0, 0, 0x13)`,
    ].join('\r\n');
    execFile('powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { windowsHide: true }, () => {});
  } catch {
    // 失败时保持原层级，不影响打开
  }
}

function toggleOrganizer() {
  if (!win || win.isDestroyed()) return;
  if (win.isVisible()) hideOrganizer();
  else showOrganizer();
}

async function captureScreenshots(prefix) {
  const save = async suffix => {
    const image = await win.webContents.capturePage();
    fs.writeFileSync(`${prefix}${suffix}.png`, image.toPNG());
  };
  setTimeout(async () => {
    showOrganizer();
    setTimeout(async () => {
      try {
        await save('-home');
        const frames = await win.webContents.executeJavaScript(`new Promise(resolve => {
          const deltas = [];
          let last = performance.now();
          const start = last;
          function loop(t) {
            deltas.push(t - last);
            last = t;
            if (t - start < 600) requestAnimationFrame(loop);
            else resolve(deltas);
          }
          requestAnimationFrame(loop);
          const card = document.querySelector('.card');
          if (card) card.click();
        })`);
        if (Array.isArray(frames) && frames.length > 0) {
          const sorted = [...frames].sort((a, b) => a - b);
          const max = sorted[sorted.length - 1];
          const p95 = sorted[Math.floor(sorted.length * 0.95)];
          console.log(`[perf] frames=${frames.length} max=${max.toFixed(1)}ms p95=${p95.toFixed(1)}ms`);
        }
        await new Promise(resolve => setTimeout(resolve, 300));
        await save('-expanded');
        await win.webContents.executeJavaScript("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
        await new Promise(resolve => setTimeout(resolve, 400));
        await save('-collapsed');
        const summary = await win.webContents.executeJavaScript(
          "window.organizer.getData().then(d => ({ total: d.snapshot.items.length, groups: d.snapshot.categories.map(g => g.name + ':' + g.items.length) }))",
        );
        console.log('[probe] items', summary.total, summary.groups.join(', '));
        const openError = await win.webContents.executeJavaScript(
          "window.organizer.openItem('Z:\\\\nope\\\\missing.lnk')",
        );
        console.log('[probe] open missing →', JSON.stringify(openError));
        win.close();
        await new Promise(resolve => setTimeout(resolve, 200));
        console.log('[probe] close survived', Boolean(win && !win.isDestroyed()));
        console.log('[screenshot] saved');
      } catch (error) {
        console.error('[screenshot]', error);
      }
      setTimeout(() => app.quit(), 400);
    }, 1400);
  }, 400);
}

async function createTray() {
  let icon = nativeImage.createEmpty();
  try {
    icon = await app.getFileIcon(process.execPath, { size: 'small' });
  } catch {
    // 拿不到图标时使用空图标
  }
  tray = new Tray(icon);
  tray.setToolTip('iOS 桌面');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '显示', click: () => showOrganizer() },
    { label: '重新分组', click: () => store && store.refresh() },
    { type: 'separator' },
    { label: '退出', click: () => app.quit() },
  ]));
  tray.on('click', () => toggleOrganizer());
}

async function bootstrap() {
  process.on('uncaughtException', error => appendCrash('uncaughtException', error));
  process.on('unhandledRejection', error => appendCrash('unhandledRejection', error));
  app.on('render-process-gone', (_event, _contents, details) => {
    appendCrash('render-process-gone', JSON.stringify(details));
  });
  app.on('second-instance', () => showOrganizer());

  app.whenReady().then(async () => {
    config = loadOrCreateConfig(configPath(), file => console.log('[config] created', file));
    applyAutostart(config.settings.autostart);
    await getWallpaperData();

    const roots = await readDesktopRoots();
    const iconScript = path.join(__dirname, 'lib', 'extract-icons.ps1')
      .replace('app.asar', 'app.asar.unpacked');
    const shellIcons = new ShellIconExtractor({ scriptPath: iconScript });
    const iconCache = new IconCache({
      cacheDir: path.join(app.getPath('userData'), 'icon-cache'),
      getIcon: filePath => shellIcons.get(filePath),
    });
    store = new DesktopStore({
      roots, scan, categorizeAll, iconCache, config,
      initialSnapshot: loadCachedSnapshot(),
    });
    store.on('update', snapshot => {
      saveSnapshot(snapshot);
      if (win && !win.isDestroyed()) {
        win.webContents.send('organizer:update', {
          wallpaperDataUrl: wallpaperCache.dataUrl, snapshot, config,
        });
      }
    });
    store.on('scan-error', error => console.error('[scan-error]', error));

    await createWindow();

    const usedHotkey = registerWithFallback(
      accelerator => globalShortcut.register(accelerator, toggleOrganizer),
      config.hotkey,
      DEFAULT_HOTKEY,
    );
    activeHotkey = usedHotkey;
    if (!usedHotkey) {
      console.warn('[hotkey] 所有热键注册失败，可通过托盘菜单显示');
    } else if (usedHotkey !== config.hotkey) {
      console.warn(`[hotkey] ${config.hotkey} 不可用，已改用 ${usedHotkey}`);
    }
    await createTray();
    console.log(`[app] ready (+${Date.now() - BOOT_AT}ms)`);

    // 先出界面与热键，扫描/图标在后台补齐，避免启动被扫描拖慢
    store.start().catch(error => console.error('[start]', error));

    if (process.env.ORG_DEV) win.webContents.openDevTools({ mode: 'detach' });
    if (process.env.ORG_AUTOSHOW) setTimeout(showOrganizer, 1500);
    if (process.env.ORG_SCREENSHOT) captureScreenshots(process.env.ORG_SCREENSHOT);
  }).catch(error => {
    console.error('[app] 启动失败', error);
  });

  app.on('before-quit', () => {
    quitting = true;
  });

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    if (store) store.dispose();
  });

  app.on('window-all-closed', () => {
    // 托盘程序保持后台运行
  });

  ipcMain.handle('organizer:data', async () => ({
    wallpaperDataUrl: await getWallpaperData(),
    snapshot: store ? store.getSnapshot() : { version: 0, items: [], categories: [] },
    config,
  }));

  ipcMain.handle('organizer:open', async (event, itemPath) => {
    // 只允许打开当前快照里的桌面条目，并且请求必须来自本应用页面
    if (!isAppFrame(event)) return '不允许的来源';
    const snapshot = store ? store.getSnapshot() : { items: [] };
    if (!isAllowedPath(buildAllowedSet(snapshot), itemPath)) return '不允许打开该路径';

    // 打开前取消置顶并授权新进程置前；等应用起来后再把桌面沉到栈底
    if (win && !win.isDestroyed()) {
      win.setAlwaysOnTop(false);
      const api = getNativeApi();
      if (api) {
        // ASFW_ANY = -1，允许随后启动的程序把窗口置前
        try { api.allowSetForegroundWindow(-1); } catch { /* 忽略 */ }
      }
    }
    let error;
    try {
      error = await shell.openPath(String(itemPath || ''));
    } catch (caught) {
      error = String(caught);
    }
    if (!error) {
      setTimeout(sendWindowToBottom, 400);
      setTimeout(sendWindowToBottom, 1500);
    }
    if (error && win && !win.isDestroyed()) {
      // 打开失败时恢复桌面在最前，避免界面沉到窗口后面
      win.setAlwaysOnTop(true);
      win.show();
      win.focus();
    }
    return error;
  });

  ipcMain.handle('organizer:hide', () => {
    hideOrganizer();
  });

  ipcMain.handle('organizer:show-in-folder', (event, itemPath) => {
    if (!isAppFrame(event)) return '不允许的来源';
    const snapshot = store ? store.getSnapshot() : { items: [] };
    if (!isAllowedPath(buildAllowedSet(snapshot), itemPath)) return '不允许的路径';
    shell.showItemInFolder(String(itemPath));
    return '';
  });

  ipcMain.handle('organizer:copy-path', (event, itemPath) => {
    if (!isAppFrame(event)) return false;
    const snapshot = store ? store.getSnapshot() : { items: [] };
    if (!isAllowedPath(buildAllowedSet(snapshot), itemPath)) return false;
    clipboard.writeText(String(itemPath));
    return true;
  });

  ipcMain.handle('organizer:refresh', event => {
    if (!isAppFrame(event)) return false;
    if (store) store.refresh();
    return true;
  });

  ipcMain.handle('organizer:update-config', (event, patch) => {
    if (!isAppFrame(event)) return { ok: false, error: '不允许的来源' };
    const snapshot = store ? store.getSnapshot() : { items: [] };
    const knownFiles = new Set(snapshot.items.map(item => item.fileName));
    const customGroups = sanitizeCustomGroups(patch && patch.customGroups)
      .map(group => ({
        name: group.name,
        items: group.items.filter(fileName => knownFiles.has(fileName)),
      }));
    const overrides = {};
    for (const [fileName, category] of Object.entries(sanitizeOverrides(patch && patch.overrides))) {
      if (knownFiles.has(fileName)) overrides[fileName] = category;
    }
    const orders = {};
    for (const [name, files] of Object.entries(sanitizeOrders(patch && patch.orders))) {
      const kept = files.filter(fileName => knownFiles.has(fileName));
      if (kept.length > 0) orders[name] = kept;
    }
    const knownGroups = new Set([...CATEGORIES, ...customGroups.map(group => group.name)]);
    const groupOrder = sanitizeGroupOrder(patch && patch.groupOrder)
      .filter(name => knownGroups.has(name));
    const labels = {};
    for (const [name, label] of Object.entries(sanitizeLabels(patch && patch.labels))) {
      if (knownGroups.has(name)) labels[name] = label;
    }
    const hidden = sanitizeHidden(patch && patch.hidden)
      .filter(fileName => knownFiles.has(fileName));
    const settings = sanitizeSettings(patch && patch.settings ? patch.settings : config.settings);
    const groupColors = {};
    for (const [name, color] of Object.entries(sanitizeGroupColors(patch && patch.groupColors))) {
      if (knownGroups.has(name)) groupColors[name] = color;
    }
    const groupEmoji = {};
    for (const [name, emoji] of Object.entries(sanitizeGroupEmoji(patch && patch.groupEmoji))) {
      if (knownGroups.has(name)) groupEmoji[name] = emoji;
    }

    let hotkey = config.hotkey;
    if (patch && typeof patch.hotkey === 'string' && patch.hotkey.trim()) {
      hotkey = patch.hotkey.trim();
    }
    if (settings.autostart !== config.settings.autostart) applyAutostart(settings.autostart);
    if (hotkey !== activeHotkey) {
      globalShortcut.unregisterAll();
      const used = registerWithFallback(
        accelerator => globalShortcut.register(accelerator, toggleOrganizer),
        hotkey,
        DEFAULT_HOTKEY,
      );
      activeHotkey = used;
      if (!used) console.warn('[hotkey] 新热键注册失败');
    }

    config = {
      ...config, hotkey, customGroups, overrides, orders, groupOrder, labels,
      hidden, settings, groupColors, groupEmoji,
    };
    writeConfig(configPath(), config);
    if (store) {
      store.config = config;
      store.refresh();
    }
    return { ok: true, config };
  });

  ipcMain.handle('organizer:quit', event => {
    if (isAppFrame(event)) app.quit();
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  bootstrap();
}
