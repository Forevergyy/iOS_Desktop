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

module.exports = { defaultConfig, mergeConfig, DEFAULT_HOTKEY };
