'use strict';
// 生成 Antigravity中文插件/plugin/agzh/data.json，并检查占位符是否一致。
// 用法：node build/build.js
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'Antigravity中文插件', 'plugin', 'agzh', 'data.json');
const untranslated = require('./ref/untranslated.json');
const supplementIdx = require('./supplement-zh.js');
const dict = require('./dict-src.js');

const errors = [];
const tokens = (s) => {
  const ph = (s.match(/\$[A-Z0-9_]+\$/g) || []).sort().join(',');
  const icu = (s.match(/\{\s*[A-Za-z0-9_]+\s*(?=\}|,\s*(?:plural|select|selectordinal|number|date|time)\b)/g) || []).map((x) => x.replace(/[{\s]/g, '')).sort().join(',');
  return ph + '|' + icu;
};

// 1. 补充翻译：英文原文 → 中文
const supplement = {};
untranslated.forEach((en, i) => {
  const zh = supplementIdx[i];
  if (typeof zh !== 'string' || !zh) { errors.push(`缺少翻译 #${i}: ${en}`); return; }
  if (tokens(en) !== tokens(zh)) errors.push(`占位符不一致 #${i}: ${en}  =>  ${zh}`);
  const opens = (s) => (s.match(/\{/g) || []).length - (s.match(/\}/g) || []).length;
  if (opens(zh) !== 0) errors.push(`花括号不配对 #${i}: ${zh}`);
  if (zh !== en) supplement[en] = zh;
});

// 2. 模板检查：中文里引用的 {n} 不能超过英文里的通配符个数
const checkPatterns = (list, name) => {
  for (const [en, zh] of list) {
    const n = en[0] === '^' ? (en.match(/\((?!\?)/g) || []).length : (en.match(/\{#?\}/g) || []).length;
    const refs = (zh.match(/\{(\d+)\}/g) || []).map((x) => +x.slice(1, -1));
    if (refs.some((r) => r < 1 || r > n)) errors.push(`${name} 模板引用越界: ${en} => ${zh}`);
    if (en[0] === '^') { try { new RegExp(en); } catch (e) { errors.push(`${name} 正则无效: ${en}`); } }
  }
};
checkPatterns(dict.mainPatterns, 'main');
checkPatterns(dict.webPatterns, 'web');
for (const [src, flags] of dict.terms) { try { new RegExp(src, flags); } catch (e) { errors.push('术语正则无效: ' + src); } }

if (errors.length) {
  console.error(errors.join('\n'));
  console.error(`\n共 ${errors.length} 个问题，未生成。`);
  process.exit(1);
}

const data = {
  version: 1,
  supplement,
  terms: dict.terms,
  mainExact: dict.mainExact,
  mainPatterns: dict.mainPatterns,
  elementHtml: dict.elementHtml,
  webExact: dict.webExact,
  attrOnly: dict.attrOnly,
  webPatterns: dict.webPatterns,
  skipSelector: [
    '[data-markdown-root]', '[data-markdown-scope]', 'pre', 'code', 'kbd', 'samp', 'textarea', 'input', 'select',
    'script', 'style', 'noscript', '[contenteditable]:not([contenteditable="false"])',
    '.monaco-editor', '.xterm', '.cm-editor', '.katex', '[data-agzh-skip]',
  ].join(','),
  // 默认设置；安装时会用“设置.json”覆盖
  settings: {
    uiLang: 'zh-CN',
    fontOverride: true,
    uiFonts: ['Anthropic Sans', 'Styrene B', 'Noto Sans SC', 'Source Han Sans SC', 'Source Han Sans CN', '思源黑体',
      'HarmonyOS Sans SC', 'MiSans', 'Microsoft YaHei UI', 'Microsoft YaHei', 'system-ui', 'sans-serif'],
    monoFonts: [],
  },
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(data));
console.log(`已生成 ${path.relative(ROOT, OUT)}：补充翻译 ${Object.keys(supplement).length} 条，` +
  `主进程词条 ${Object.keys(dict.mainExact).length}+${dict.mainPatterns.length}，` +
  `界面词条 ${Object.keys(dict.webExact).length}+${Object.keys(dict.attrOnly).length}+${dict.webPatterns.length}，术语 ${dict.terms.length}`);
