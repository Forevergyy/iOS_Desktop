const {
  app, BrowserWindow, Tray, Menu, globalShortcut, ipcMain, shell, screen, nativeImage,
} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { scan, readDesktopRoots } = require('./lib/scan-desktop');
const { categorizeAll } = require('./lib/categorize');
const { IconCache } = require('./lib/icons');
const { DesktopStore } = require('./lib/store');
const { defaultConfig, mergeConfig } = require('./lib/config');
const { parseWallpaperRegOutput, readWallpaperPath, wallpaperDataUrl } = require('./lib/wallpaper');

let win = null;
let tray = null;
let store = null;
let config = defaultConfig();
let wallpaperValue = null;

function configPath() {
  return path.join(app.getPath('userData'), 'config.json');
}

function loadConfig() {
  try {
    return mergeConfig(JSON.parse(fs.readFileSync(configPath(), 'utf8')));
  } catch {
    return defaultConfig();
  }
}

function createWindow() {
  win = new BrowserWindow({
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
  win.on('blur', () => {
    if (win && win.isVisible()) hideOrganizer();
  });
  return win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

function showOrganizer() {
  if (!win) return;
  const started = performance.now();
  win.setBounds(screen.getPrimaryDisplay().bounds);
  win.show();
  win.focus();
  win.webContents.send('organizer:show');
  console.log(`[perf] show ${(performance.now() - started).toFixed(1)}ms`);
}

function hideOrganizer() {
  if (win && win.isVisible()) win.hide();
}

function toggleOrganizer() {
  if (!win) return;
  if (win.isVisible()) hideOrganizer();
  else showOrganizer();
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
  app.on('second-instance', () => showOrganizer());

  app.whenReady().then(async () => {
    config = loadConfig();
    wallpaperValue = await wallpaperDataUrl(
      parseWallpaperRegOutput(await readWallpaperPath()) || '',
    );

    const roots = await readDesktopRoots();
    const iconCache = new IconCache({
      cacheDir: path.join(app.getPath('userData'), 'icon-cache'),
      getIcon: async filePath => {
        const image = await app.getFileIcon(filePath, { size: 'large' });
        return image.isEmpty() ? null : image.toDataURL();
      },
    });
    store = new DesktopStore({ roots, scan, categorizeAll, iconCache, config });
    store.on('update', snapshot => {
      if (win && !win.isDestroyed()) {
        win.webContents.send('organizer:update', { wallpaperDataUrl: wallpaperValue, snapshot });
      }
    });
    store.on('scan-error', error => console.error('[scan-error]', error));
    await store.start();

    await createWindow();

    const registered = globalShortcut.register(config.hotkey, toggleOrganizer);
    if (!registered) console.warn(`[hotkey] 注册失败，可在配置中更换: ${config.hotkey}`);
    await createTray();
    console.log('[app] ready');

    if (process.env.ORG_DEV) win.webContents.openDevTools({ mode: 'detach' });
    if (process.env.ORG_AUTOSHOW) setTimeout(showOrganizer, 1500);
  }).catch(error => {
    console.error('[app] 启动失败', error);
  });

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    if (store) store.dispose();
  });

  app.on('window-all-closed', () => {
    // 托盘程序保持后台运行
  });

  ipcMain.handle('organizer:data', () => ({
    wallpaperDataUrl: wallpaperValue,
    snapshot: store ? store.getSnapshot() : { version: 0, items: [], categories: [] },
  }));

  ipcMain.handle('organizer:open', async (_event, itemPath) => {
    hideOrganizer();
    try {
      return await shell.openPath(String(itemPath || ''));
    } catch (error) {
      return String(error);
    }
  });

  ipcMain.handle('organizer:hide', () => {
    hideOrganizer();
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  bootstrap();
}
