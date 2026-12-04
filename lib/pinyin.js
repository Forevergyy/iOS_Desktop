let pinyinFn = null;
try {
  ({ pinyin: pinyinFn } = require('pinyin-pro'));
} catch {
  pinyinFn = null;
}

function searchMeta(name) {
  const text = String(name || '');
  let pinyin = '';
  if (pinyinFn) {
    try {
      pinyin = pinyinFn(text, { pattern: 'first', toneType: 'none' })
        .replace(/\s+/g, '')
        .toLowerCase();
    } catch {
      pinyin = '';
    }
  }
  if (!pinyin) pinyin = text.toLowerCase();
  const first = (pinyin[0] || '').toUpperCase();
  return { pinyin, initial: /^[A-Z]$/.test(first) ? first : '#' };
}

module.exports = { searchMeta };
