// globalShortcut.register 对非法 accelerator 会直接抛错（而不是返回 false）。
// 这里统一兜住，并在首选不可用时回退到默认热键。
function registerWithFallback(register, preferred, fallback) {
  for (const accelerator of [preferred, fallback]) {
    if (!accelerator) continue;
    try {
      if (register(accelerator)) return accelerator;
    } catch {
      // 非法 accelerator，继续尝试下一个
    }
  }
  return null;
}

module.exports = { registerWithFallback };
