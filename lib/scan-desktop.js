const { execFile } = require('node:child_process');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const { join } = require('node:path');
const { decodeConsoleOutput } = require('./wintext');

const DOC_EXTS = new Set([
  '.doc', '.docx', '.pdf', '.ppt', '.pptx', '.txt', '.md',
  '.html', '.htm', '.xls', '.xlsx', '.csv',
]);
const EXE_EXTS = new Set(['.exe', '.bat', '.cmd', '.msi']);
const SYSTEM_NAMES = new Set(['desktop.ini', 'thumbs.db']);

function parseDesktopRegOutput(stdout) {
  if (typeof stdout !== 'string' || stdout.length === 0) return null;
  const match = stdout.match(/^\s*Desktop\s+REG_(?:EXPAND_)?SZ\s+(.+?)\s*$/mi);
  return match ? match[1] : null;
}

function expandEnv(input, env = process.env) {
  if (typeof input !== 'string') return '';
  return input.replace(/%([^%]+)%/g, (whole, name) => {
    const key = Object.keys(env).find(k => k.toLowerCase() === name.toLowerCase());
    return key ? env[key] : whole;
  });
}

function extOf(fileName) {
  const i = fileName.lastIndexOf('.');
  return i > 0 ? fileName.slice(i).toLowerCase() : '';
}

function classifyEntry(fileName, isDir) {
  if (isDir) return 'directory';
  const ext = extOf(fileName);
  if (ext === '.lnk') return 'shortcut';
  if (EXE_EXTS.has(ext)) return 'exe';
  if (DOC_EXTS.has(ext)) return 'document';
  return 'other';
}

function mergeItems(items) {
  const seen = new Set();
  const merged = [];
  for (const item of items) {
    const key = String(item.fileName).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }
  return merged;
}

async function scan(roots) {
  const items = [];
  for (const root of roots) {
    if (!root || !root.path) continue;
    let entries;
    try {
      entries = await fsp.readdir(root.path, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const fileName = entry.name;
      if (SYSTEM_NAMES.has(fileName.toLowerCase())) continue;
      const fullPath = join(root.path, fileName);
      let stat;
      try {
        stat = await fsp.stat(fullPath);
      } catch {
        continue;
      }
      const isDir = stat.isDirectory();
      const ext = isDir ? '' : extOf(fileName);
      const name = ext ? fileName.slice(0, fileName.length - ext.length) : fileName;
      items.push({
        fileName,
        name,
        path: fullPath,
        root: root.root,
        kind: classifyEntry(fileName, isDir),
        ext,
        hasGit: isDir ? fs.existsSync(join(fullPath, '.git')) : false,
        mtimeMs: stat.mtimeMs,
        size: stat.size,
      });
    }
  }
  return mergeItems(items);
}

function regQuery(key, valueName) {
  return new Promise(resolve => {
    execFile('reg', ['query', key, '/v', valueName],
      { windowsHide: true, encoding: 'buffer' }, (err, stdout) => {
        resolve(err ? '' : decodeConsoleOutput(stdout));
      });
  });
}

async function readDesktopRoots(env = process.env) {
  const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders';
  const stdout = await regQuery(key, 'Desktop');
  const parsed = parseDesktopRegOutput(stdout);
  const roots = [];
  if (parsed) {
    const userPath = expandEnv(parsed, env);
    if (userPath) roots.push({ path: userPath, root: 'user' });
  }
  if (env.PUBLIC) roots.push({ path: join(env.PUBLIC, 'Desktop'), root: 'public' });
  return roots;
}

module.exports = {
  parseDesktopRegOutput,
  expandEnv,
  classifyEntry,
  mergeItems,
  scan,
  readDesktopRoots,
};
