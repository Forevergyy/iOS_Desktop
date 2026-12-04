const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_HOTKEY = 'Control+Alt+Space';

function defaultConfig() {
  return { hotkey: DEFAULT_HOTKEY, overrides: {} };
}

function mergeConfig(raw) {
  const config = defaultConfig();
  if (!raw || typeof raw !== 'object') return config;
  if (typeof raw.hotkey === 'string' && raw.hotkey.length > 0) config.hotkey = raw.hotkey;
  if (raw.overrides && typeof raw.overrides === 'object' && !Array.isArray(raw.overrides)) {
    config.overrides = raw.overrides;
  }
  return config;
}

function loadOrCreateConfig(filePath, onCreated = () => {}) {
  try {
    return mergeConfig(JSON.parse(fs.readFileSync(filePath, 'utf8')));
  } catch {
    const config = defaultConfig();
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
      onCreated(filePath);
    } catch {
      // 写配置失败不影响启动
    }
    return config;
  }
}

module.exports = { defaultConfig, mergeConfig, loadOrCreateConfig, DEFAULT_HOTKEY };
