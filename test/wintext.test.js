const { test } = require('node:test');
const assert = require('node:assert/strict');
const { decodeConsoleOutput } = require('../lib/wintext.js');

test('GBK 控制台输出被正确解码', () => {
  // “中文测试” 的 GBK 字节
  const gbk = Buffer.from([0xD6, 0xD0, 0xCE, 0xC4, 0xB2, 0xE2, 0xCA, 0xD4]);
  assert.equal(decodeConsoleOutput(gbk), '中文测试');
});

test('普通字符串与空值原样返回', () => {
  assert.equal(decodeConsoleOutput('D:\\Desktop'), 'D:\\Desktop');
  assert.equal(decodeConsoleOutput(''), '');
});
