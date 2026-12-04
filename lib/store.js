const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const { searchMeta } = require('./pinyin');

class DesktopStore extends EventEmitter {
  constructor({
    roots, scan, categorizeAll, iconCache, config, watchFactory,
    debounceMs = 300, maxWaitMs = 1000, rearmDelayMs = 2000, initialSnapshot = null,
  }) {
    super();
    this.roots = roots || [];
    this.scan = scan;
    this.categorizeAll = categorizeAll;
    this.iconCache = iconCache;
    this.config = config || {};
    this.watchFactory = watchFactory || ((rootPath, onChange) => fs.watch(rootPath, onChange));
    this.debounceMs = debounceMs;
    this.maxWaitMs = maxWaitMs;
    this.rearmDelayMs = rearmDelayMs;
    this.snapshot = initialSnapshot || { version: 0, items: [], categories: [] };
    this.watchers = [];
    this.timer = null;
    this.maxTimer = null;
    this.rearmTimers = new Set();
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
      const hidden = new Set(this.config.hidden || []);
      for (const item of items) {
        const meta = searchMeta(item.name);
        item.pinyin = meta.pinyin;
        item.initial = meta.initial;
        item.hidden = hidden.has(item.fileName);
        item.groupName = '';
      }
      const categories = this.categorizeAll(
        items.filter(item => !item.hidden),
        this.config.overrides || {},
        this.config.customGroups || [],
        this.config.orders || {},
        this.config.groupOrder || [],
      );
      for (const group of categories) {
        for (const item of group.items) item.groupName = group.name;
      }
      await Promise.all(items.map(async item => {
        try {
          item.icon = await this.iconCache.get(item);
        } catch {
          item.icon = null;
        }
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
      this._armWatcher(root);
    }
  }

  _armWatcher(root) {
    if (this.disposed) return;
    try {
      const watcher = this.watchFactory(root.path, () => this._scheduleRefresh());
      if (!watcher) return;
      if (typeof watcher.on === 'function') {
        const rearm = () => this._rearmWatcher(root, watcher);
        watcher.on('error', rearm);
        watcher.on('close', rearm);
      }
      this.watchers.push(watcher);
    } catch {
      // 根目录不可用时不阻塞其余部分
    }
  }

  _rearmWatcher(root, watcher) {
    if (this.disposed || watcher.__organizerRearming) return;
    watcher.__organizerRearming = true;
    try {
      watcher.close();
    } catch {
      // 忽略关闭错误
    }
    this.watchers = this.watchers.filter(item => item !== watcher);
    const timer = setTimeout(() => {
      this.rearmTimers.delete(timer);
      if (!this.disposed) this._armWatcher(root);
    }, this.rearmDelayMs);
    this.rearmTimers.add(timer);
  }

  _scheduleRefresh() {
    if (this.disposed) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this._flushRefresh(), this.debounceMs);
    // 事件持续不断时，防抖计时器会一直被重置；用上限计时器保证最终刷新。
    if (!this.maxTimer) {
      this.maxTimer = setTimeout(() => this._flushRefresh(), this.maxWaitMs);
    }
  }

  _flushRefresh() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.maxTimer) {
      clearTimeout(this.maxTimer);
      this.maxTimer = null;
    }
    this.refresh();
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.maxTimer) {
      clearTimeout(this.maxTimer);
      this.maxTimer = null;
    }
    for (const timer of this.rearmTimers) clearTimeout(timer);
    this.rearmTimers.clear();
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
