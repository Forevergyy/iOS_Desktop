const crypto = require('node:crypto');
const fsp = require('node:fs/promises');
const { join } = require('node:path');

class IconCache {
  constructor({ cacheDir, getIcon, version = 'v4' }) {
    this.cacheDir = cacheDir;
    this.getIcon = getIcon;
    this.version = version;
    this.memory = new Map();
  }

  keyFor(item) {
    return crypto.createHash('sha1')
      .update(`${this.version}|${item.path}|${item.mtimeMs}|${item.size}`)
      .digest('hex');
  }

  async get(item) {
    const key = this.keyFor(item);
    if (this.memory.has(key)) return this.memory.get(key);

    const cacheFile = join(this.cacheDir, `${key}.txt`);
    try {
      const cached = await fsp.readFile(cacheFile, 'utf8');
      if (cached) {
        this.memory.set(key, cached);
        return cached;
      }
    } catch {
      // 缓存未命中，继续提取
    }

    let dataUrl;
    try {
      dataUrl = await this.getIcon(item.path);
    } catch {
      return null;
    }
    if (!dataUrl) return null;

    this.memory.set(key, dataUrl);
    try {
      await fsp.mkdir(this.cacheDir, { recursive: true });
      await fsp.writeFile(cacheFile, dataUrl, 'utf8');
    } catch {
      // 写盘失败不影响使用
    }
    return dataUrl;
  }
}

module.exports = { IconCache };
