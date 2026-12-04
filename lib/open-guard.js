const { resolve } = require('node:path');

function normalizeForCompare(filePath) {
  if (typeof filePath !== 'string' || filePath.length === 0) return null;
  try {
    return resolve(filePath).toLowerCase();
  } catch {
    return null;
  }
}

function buildAllowedSet(snapshot) {
  const allowed = new Set();
  for (const item of (snapshot && snapshot.items) || []) {
    const key = normalizeForCompare(item.path);
    if (key) allowed.add(key);
  }
  return allowed;
}

function isAllowedPath(allowed, candidate) {
  const key = normalizeForCompare(candidate);
  return key !== null && allowed.has(key);
}

module.exports = { buildAllowedSet, isAllowedPath };
