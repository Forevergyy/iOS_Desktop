const fs = require('node:fs');
const path = require('node:path');
const { CATEGORIES } = require('./categorize');

const DEFAULT_HOTKEY = 'Control+Alt+Space';
const MAX_CUSTOM_GROUPS = 30;

const DEFAULT_SETTINGS = {
  showEmoji: true,
  largeIcons: false,
  monochromeIcons: false,
  animations: true,
  autostart: false,
};

function defaultConfig() {
  return {
    version: 2,
    hotkey: DEFAULT_HOTKEY,
    overrides: {},
    customGroups: [],
    orders: {},
    groupOrder: [],
    labels: {},
    hidden: [],
    settings: { ...DEFAULT_SETTINGS },
    groupColors: {},
    groupEmoji: {},
  };
}

function sanitizeHidden(raw) {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter(name => typeof name === 'string' && name.length > 0))];
}

function sanitizeSettings(raw) {
  const settings = { ...DEFAULT_SETTINGS };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return settings;
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (typeof raw[key] === 'boolean') settings[key] = raw[key];
  }
  return settings;
}

function sanitizeGroupColors(raw) {
  const result = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result;
  for (const [name, color] of Object.entries(raw)) {
    if (typeof name !== 'string' || name.length === 0) continue;
    if (typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)) {
      result[name] = color.toLowerCase();
    }
  }
  return result;
}

function sanitizeGroupEmoji(raw) {
  const result = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result;
  for (const [name, emoji] of Object.entries(raw)) {
    if (typeof name !== 'string' || name.length === 0) continue;
    if (typeof emoji !== 'string') continue;
    const trimmed = emoji.trim().slice(0, 8);
    if (trimmed) result[name] = trimmed;
  }
  return result;
}

function sanitizeGroupOrder(raw) {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter(name => typeof name === 'string' && name.length > 0))];
}

function sanitizeLabels(raw) {
  const result = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result;
  for (const [name, label] of Object.entries(raw)) {
    if (typeof name !== 'string' || name.length === 0) continue;
    if (typeof label !== 'string') continue;
    const trimmed = label.trim().slice(0, 20);
    if (trimmed && trimmed !== name) result[name] = trimmed;
  }
  return result;
}

function sanitizeOrders(raw) {
  const result = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result;
  for (const [name, list] of Object.entries(raw)) {
    if (typeof name !== 'string' || name.length === 0 || !Array.isArray(list)) continue;
    const files = [...new Set(list.filter(file => typeof file === 'string' && file.length > 0))];
    if (files.length > 0) result[name] = files;
  }
  return result;
}

function sanitizeCustomGroups(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const result = [];
  for (const group of raw) {
    if (!group || typeof group.name !== 'string') continue;
    const name = group.name.trim().slice(0, 20);
    if (!name || CATEGORIES.includes(name) || seen.has(name)) continue;
    const items = Array.isArray(group.items)
      ? [...new Set(group.items.filter(item => typeof item === 'string' && item.length > 0))]
      : [];
    seen.add(name);
    result.push({ name, items });
    if (result.length >= MAX_CUSTOM_GROUPS) break;
  }
  return result;
}

function sanitizeOverrides(raw) {
  const result = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result;
  for (const [fileName, category] of Object.entries(raw)) {
    if (typeof fileName === 'string' && CATEGORIES.includes(category)) {
      result[fileName] = category;
    }
  }
  return result;
}

function mergeConfig(raw) {
  const config = defaultConfig();
  if (!raw || typeof raw !== 'object') return config;
  if (typeof raw.hotkey === 'string' && raw.hotkey.length > 0) config.hotkey = raw.hotkey;
  config.overrides = sanitizeOverrides(raw.overrides);
  config.customGroups = sanitizeCustomGroups(raw.customGroups);
  config.orders = sanitizeOrders(raw.orders);
  config.groupOrder = sanitizeGroupOrder(raw.groupOrder);
  config.labels = sanitizeLabels(raw.labels);
  config.hidden = sanitizeHidden(raw.hidden);
  config.settings = sanitizeSettings(raw.settings);
  config.groupColors = sanitizeGroupColors(raw.groupColors);
  config.groupEmoji = sanitizeGroupEmoji(raw.groupEmoji);
  return config;
}

function writeConfig(filePath, config) {
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const payload = {
      version: 2,
      hotkey: config.hotkey,
      overrides: config.overrides,
      customGroups: config.customGroups,
      orders: config.orders || {},
      groupOrder: config.groupOrder || [],
      labels: config.labels || {},
      hidden: config.hidden || [],
      settings: config.settings || { ...DEFAULT_SETTINGS },
      groupColors: config.groupColors || {},
      groupEmoji: config.groupEmoji || {},
    };
    fs.writeFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    return true;
  } catch {
    return false;
  }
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

module.exports = {
  defaultConfig, mergeConfig, loadOrCreateConfig, writeConfig,
  sanitizeCustomGroups, sanitizeOverrides, sanitizeOrders,
  sanitizeGroupOrder, sanitizeLabels, sanitizeSettings, sanitizeHidden,
  sanitizeGroupColors, sanitizeGroupEmoji, DEFAULT_HOTKEY,
};
