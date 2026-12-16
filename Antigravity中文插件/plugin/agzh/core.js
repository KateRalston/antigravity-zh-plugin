// Antigravity 中文插件 —— 翻译核心（主进程和页面共用；必须保持自包含）
function agzhMakeTranslator(d) {
  var norm = function (s) { return String(s).replace(/\s+/g, ' ').trim(); };
  var text = new Map(), attr = new Map(), html = new Map();
  var k;
  for (k in d.exact || {}) { text.set(norm(k), d.exact[k]); attr.set(norm(k), d.exact[k]); }
  for (k in d.attr || {}) attr.set(norm(k), d.attr[k]);
  for (k in d.html || {}) html.set(norm(k), d.html[k]);
  var esc = function (s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); };
  var pats = [];
  (d.patterns || []).forEach(function (p) {
    try {
      var en = p[0], src;
      if (en.charAt(0) === '^') src = en;
      else src = '^' + esc(norm(en)).replace(/\\\{\\\}/g, '(.+?)').replace(/\\\{#\\\}/g, '(\\d[\\d,.]*)') + '$';
      pats.push([new RegExp(src), p[1]]);
    } catch (e) { /* 忽略坏模板 */ }
  });
  var LETTER = /[A-Za-z]/;
  var cacheT = new Map(), cacheA = new Map();
  function look(s, map, cache) {
    if (typeof s !== 'string' || s.length > 3000 || !LETTER.test(s)) return null;
    var r = cache.get(s);
    if (r !== undefined) return r;
    r = null;
    var n = norm(s);
    if (n) {
      var hit = map.get(n);
      if (hit == null && n.length <= 800) {
        for (var i = 0; i < pats.length; i++) {
          var m = pats[i][0].exec(n);
          if (m) {
            hit = pats[i][1].replace(/\{(\d+)\}/g, function (_, j) { return m[+j] == null ? '' : m[+j]; });
            break;
          }
        }
      }
      if (hit != null) {
        var lead = s.match(/^\s*/)[0], trail = s.match(/\s*$/)[0];
        r = lead + hit + trail;
      }
    }
    if (cache.size > 20000) cache.clear();
    cache.set(s, r);
    return r;
  }
  function block(s) {
    var r = look(s, text, cacheT);
    if (r != null || typeof s !== 'string' || s.indexOf('\n') < 0) return r;
    var any = false;
    var out = s.split('\n').map(function (line) {
      var x = look(line, text, cacheT);
      if (x != null) { any = true; return x; }
      return line;
    });
    return any ? out.join('\n') : null;
  }
  return {
    text: function (s) { return look(s, text, cacheT); },
    attr: function (s) { return look(s, attr, cacheA); },
    block: block,
    html: function (s) { var v = html.get(norm(s)); return v == null ? null : v; },
  };
}
if (typeof module !== 'undefined' && module.exports) module.exports = agzhMakeTranslator;
