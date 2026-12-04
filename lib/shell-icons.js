const { execFile } = require('node:child_process');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

function defaultRunScript(scriptPath, timeoutMs = 60000) {
  return async paths => {
    const stamp = `${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const inputFile = path.join(os.tmpdir(), `org-icon-in-${stamp}.json`);
    const outputFile = path.join(os.tmpdir(), `org-icon-out-${stamp}.json`);
    try {
      await fsp.writeFile(inputFile, JSON.stringify(paths), 'utf8');
      await new Promise(resolve => {
        execFile('powershell.exe', [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy', 'Bypass',
          '-File', scriptPath,
          inputFile,
          outputFile,
        ], { windowsHide: true, timeout: timeoutMs }, () => resolve());
      });
      const text = await fsp.readFile(outputFile, 'utf8');
      return JSON.parse(text.replace(/^﻿/, '')) || {};
    } catch {
      return {};
    } finally {
      fsp.unlink(inputFile).catch(() => {});
      fsp.unlink(outputFile).catch(() => {});
    }
  };
}

// 按批合并请求：一次 PowerShell 调用取回一批图标，避免每个图标起一个进程。
class ShellIconExtractor {
  constructor({ scriptPath, runScript, batchDelayMs = 80 }) {
    this.scriptPath = scriptPath;
    this.runScript = runScript || defaultRunScript(scriptPath);
    this.batchDelayMs = batchDelayMs;
    this.pending = new Map();
    this.timer = null;
    this.running = false;
  }

  get(iconPath) {
    return new Promise(resolve => {
      const resolvers = this.pending.get(iconPath) || [];
      resolvers.push(resolve);
      this.pending.set(iconPath, resolvers);
      this._schedule();
    });
  }

  _schedule() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this._flush();
    }, this.batchDelayMs);
  }

  async _flush() {
    if (this.running || this.pending.size === 0) return;
    this.running = true;
    const batch = this.pending;
    this.pending = new Map();
    let result = {};
    try {
      result = await this.runScript([...batch.keys()]);
    } catch {
      result = {};
    }
    for (const [iconPath, resolvers] of batch) {
      const base64 = result[iconPath];
      const dataUrl = base64 ? `data:image/png;base64,${base64}` : null;
      for (const resolve of resolvers) resolve(dataUrl);
    }
    this.running = false;
    if (this.pending.size > 0) this._schedule();
  }
}

module.exports = { ShellIconExtractor };
