const { EventEmitter } = require('node:events');
const fs = require('node:fs');

class DesktopStore extends EventEmitter {
  constructor({ roots, scan, categorizeAll, iconCache, config, watchFactory, debounceMs = 300 }) {
    super();
    this.roots = roots || [];
    this.scan = scan;
    this.categorizeAll = categorizeAll;
    this.iconCache = iconCache;
    this.config = config || {};
    this.watchFactory = watchFactory || ((rootPath, onChange) => fs.watch(rootPath, onChange));
    this.debounceMs = debounceMs;
    this.snapshot = { version: 0, items: [], categories: [] };
    this.watchers = [];
    this.timer = null;
    this.disposed = false;
  }

  async start() {
    await this.refresh();
    this._startWatchers();
  }

  getSnapshot() {
    return this.snapshot;
  }

  async refresh() {
    if (this.disposed) return;
    try {
      const items = await this.scan(this.roots);
      const categories = this.categorizeAll(items, this.config.overrides || {});
      await Promise.all(categories.flatMap(group => group.items).map(async item => {
        item.icon = await this.iconCache.get(item);
      }));
      this.snapshot = {
        version: this.snapshot.version + 1,
        items,
        categories,
      };
      this.emit('update', this.snapshot);
    } catch (err) {
      this.emit('scan-error', err);
    }
  }

  _startWatchers() {
    for (const root of this.roots) {
      try {
        this.watchers.push(this.watchFactory(root.path, () => this._scheduleRefresh()));
      } catch {
        // 根目录不可用时不阻塞其余部分
      }
    }
  }

  _scheduleRefresh() {
    if (this.disposed) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.refresh();
    }, this.debounceMs);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    for (const watcher of this.watchers) {
      try {
        watcher.close();
      } catch {
        // 忽略关闭错误
      }
    }
    this.watchers = [];
  }
}

module.exports = { DesktopStore };
