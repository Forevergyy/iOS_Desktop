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
    if (process.env.ORG_SCREENSHOT) captureScreenshots(process.env.ORG_SCREENSHOT);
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
