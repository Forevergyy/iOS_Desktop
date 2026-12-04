const { execFile } = require('node:child_process');
const fsp = require('node:fs/promises');
const { extname } = require('node:path');
const { decodeConsoleOutput } = require('./wintext');

const MIME = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.bmp': 'image/bmp',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
};

function parseWallpaperRegOutput(stdout) {
  if (typeof stdout !== 'string' || stdout.length === 0) return null;
  const match = stdout.match(/^\s*Wallpaper\s+REG_(?:EXPAND_)?SZ\s+(.+?)\s*$/mi);
  return match ? match[1] : null;
}

function readWallpaperPath() {
  return new Promise(resolve => {
    execFile('reg', ['query', 'HKCU\\Control Panel\\Desktop', '/v', 'Wallpaper'],
      { windowsHide: true, encoding: 'buffer' },
      (err, stdout) => resolve(err ? '' : decodeConsoleOutput(stdout)));
  });
}

async function wallpaperDataUrl(filePath) {
  if (typeof filePath !== 'string' || filePath.length === 0) return null;
  try {
    const buffer = await fsp.readFile(filePath);
    const mime = MIME[extname(filePath).toLowerCase()] || 'image/jpeg';
    return `data:${mime};base64,${buffer.toString('base64')}`;
  } catch {
    return null;
  }
}

module.exports = { parseWallpaperRegOutput, readWallpaperPath, wallpaperDataUrl };
