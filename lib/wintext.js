// Windows 控制台程序（reg.exe 等）按当前代码页输出，中文系统通常是 GBK。
// Node 的 execFile 默认按 UTF-8 解码，会把中文路径变成乱码，这里统一按 GBK 解码。
function decodeConsoleOutput(output) {
  if (!Buffer.isBuffer(output)) return typeof output === 'string' ? output : '';
  try {
    return new TextDecoder('gbk').decode(output);
  } catch {
    return output.toString('utf8');
  }
}

module.exports = { decodeConsoleOutput };
