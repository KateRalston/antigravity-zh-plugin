// 在 Node 里模拟页面，验证合并后的中文目录
const fs = require('fs'), path = require('path');
const P = path.join(__dirname, '..', '..', 'Antigravity中文插件', 'plugin', 'agzh');
const core = require(path.join(P, 'core.js'));
const src = fs.readFileSync(path.join(P, 'page.js'), 'utf8').replace('/*__CORE__*/null', () => core.toString());
const data = JSON.parse(fs.readFileSync(path.join(P, 'data.json'), 'utf8'));
const ref = path.join(__dirname, '..', 'ref');
const files = { 'en': 'i18n-en.json', 'zh-CN': 'i18n-zh-CN.json' };
const win = {
  location: { href: 'http://127.0.0.1:1/', origin: 'http://127.0.0.1:1' },
  fetch: async (url) => {
    const m = /\/i18n\/([^/?]+)\.json/.exec(String(url));
    const f = m && files[m[1]];
    if (!f) return new Response('nf', { status: 404 });
    return new Response(fs.readFileSync(path.join(ref, f)), { status: 200 });
  },
};
win.window = win;
const doc = { readyState: 'complete', body: null, documentElement: null, addEventListener() {} };
win.addEventListener = () => {};
const fn = new Function('window', 'document', 'location', 'HTMLElement', 'NodeFilter', 'MutationObserver',
  'return (' + src + ')');
const install = fn(win, doc, win.location, undefined, {}, function () {});
const cfg = { enabled: true, catalog: true, uiLang: 'zh-CN', supplement: data.supplement, terms: data.terms,
  exact: data.webExact, attrOnly: data.attrOnly, patterns: data.webPatterns, skip: data.skipSelector };
install(cfg);
(async () => {
  const t0 = Date.now();
  const r = await win.fetch('http://127.0.0.1:1/i18n/en.json?v=abc');
  const cat = await r.json();
  const en = require(path.join(ref, 'i18n-en.json'));
  const tok = (s) => ((s.match(/\$[A-Z0-9_]+\$/g) || []).sort().join(',') + '|' +
    (s.match(/\{\s*[A-Za-z0-9_]+\s*(?=\}|,\s*(?:plural|select|selectordinal|number|date|time)\b)/g) || []).map((x) => x.replace(/[{\s]/g, '')).sort().join(','));
  let same = 0, bad = 0, total = 0; const sameList = [], leftover = {};
  for (const id in en) {
    total++;
    const e = en[id].message, z = cat[id] && cat[id].message;
    if (z === e && /[A-Za-z]{2}/.test(e)) { same++; sameList.push(e); }
    if (tok(e) !== tok(z)) { bad++; if (bad < 5) console.log('占位符不一致', id, e, '=>', z); }
    for (const w of (z.match(/\b[A-Z][a-z]{3,}\b/g) || [])) leftover[w] = (leftover[w] || 0) + 1;
  }
  console.log({ total, sameAsEnglish: same, placeholderMismatch: bad, ms: Date.now() - t0 });
  console.log('仍为英文的条目：', JSON.stringify(sameList));
  console.log('中文里残留最多的英文词：', Object.entries(leftover).sort((a, b) => b[1] - a[1]).slice(0, 60).map(([k, v]) => k + ':' + v).join(' '));
  const zhRaw = require(path.join(ref, 'i18n-zh-CN.json'));
  let n = 0;
  for (const id in cat) { if (zhRaw[id] && zhRaw[id].message !== cat[id].message && zhRaw[id].message !== en[id].message && n < 25) { n++; console.log('术语修正：', zhRaw[id].message, '=>', cat[id].message); } }
})();
