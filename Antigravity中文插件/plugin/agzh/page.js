function agzhInstall(cfg) {
  // Antigravity 中文插件 —— 页面端（在页面主环境中、页面脚本之前运行）
  'use strict';
  // 主界面配置和内置小页面配置各装一次（断线页等会在主界面同一个视图里打开）
  var GUARD = cfg && cfg.forceDom ? '__agzhInternal' : '__agzhInstalled';
  if (!cfg || window[GUARD]) return;
  window[GUARD] = true;
  var makeTranslator = (/*__CORE__*/null);
  var T = makeTranslator({ exact: cfg.exact, attr: cfg.attrOnly, patterns: cfg.patterns, html: cfg.html });

  // ---------- 1. 语言目录：把 /i18n/*.json 换成“官方中文 + 补充翻译” ----------
  if (cfg.catalog) {
    var origFetch = window.fetch;
    var sup = cfg.supplement || {};
    var terms = [];
    (cfg.terms || []).forEach(function (t) { try { terms.push([new RegExp(t[0], t[1]), t[2]]); } catch (e) { } });
    var CJK = /[⺀-鿿豈-﫿　-〿＀-￯“”‘’]/;
    var fixTerms = function (s) {
      if (typeof s !== 'string' || !/[A-Za-z]/.test(s)) return s;
      var out = s, changed = false;
      terms.forEach(function (t) {
        out = out.replace(t[0], function () {
          var g = arguments;
          changed = true;
          return '\u0001' + t[1].replace(/\$(\d)/g, function (_, i) { return g[+i] == null ? '' : g[+i]; }) + '\u0001';
        });
      });
      if (!changed) return s;
      // 去掉中文与替换词之间多余的空格
      out = out.replace(/(\s*)\u0001([^\u0001]*)\u0001(\s*)/g, function (m, a, w, b, off, str) {
        var prev = str.charAt(off - 1), next = str.charAt(off + m.length);
        // 只有两边都是中文时才去掉空格；替换词以英文开头/结尾（如“Google 云端硬盘”）时保留
        var left = a && prev && (!CJK.test(prev) || !CJK.test(w.charAt(0))) ? ' ' : '';
        var right = b && next && (!CJK.test(next) || !CJK.test(w.charAt(w.length - 1))) ? ' ' : '';
        return left + w + right;
      });
      return out;
    };
    var catalogPromise = null;
    var buildCatalog = function (href) {
      var mk = function (loc) {
        var u = new URL(href);
        u.pathname = u.pathname.replace(/\/i18n\/[^/]+\.json$/, '/i18n/' + loc + '.json');
        return u.href;
      };
      var get = function (loc) {
        return origFetch.call(window, mk(loc), { credentials: 'same-origin' })
          .then(function (r) { return r.ok ? r.json() : null; })
          .catch(function () { return null; });
      };
      return Promise.all([get('en'), get('zh-CN')]).then(function (res) {
        var en = res[0], zh = res[1];
        if (!en || typeof en !== 'object') return zh;
        var out = {};
        Object.keys(en).forEach(function (id) {
          var e = en[id] || {}, z = zh && zh[id];
          var em = e.message;
          if (z && typeof z.message === 'string' && z.message !== em) {
            var fixed = fixTerms(z.message);
            out[id] = fixed === z.message ? z : Object.assign({}, z, { message: fixed });
          } else if (typeof em === 'string' && Object.prototype.hasOwnProperty.call(sup, em)) {
            out[id] = Object.assign({}, e, { message: sup[em] });
          } else {
            out[id] = z || e;
          }
        });
        if (zh) Object.keys(zh).forEach(function (id) { if (!out[id]) out[id] = zh[id]; });
        return out;
      });
    };
    var I18N = /\/i18n\/[A-Za-z]{2,3}(?:-[A-Za-z0-9]+)*\.json(?:[?#]|$)/;
    window.fetch = function (input, init) {
      try {
        var url = typeof input === 'string' ? input : (input && (input.href || input.url));
        if (url && I18N.test(url)) {
          var u = new URL(url, location.href);
          if (u.origin === location.origin) {
            var self = this, args = arguments;
            catalogPromise = catalogPromise || buildCatalog(u.href);
            return catalogPromise.then(function (cat) {
              if (!cat) return origFetch.apply(self, args);
              return new Response(JSON.stringify(cat), { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
            });
          }
        }
      } catch (e) { }
      return origFetch.apply(this, arguments);
    };
  }

  // ---------- 2. 界面语言：让日期、数字等也按中文格式 ----------
  if (cfg.uiLang) {
    try {
      var ch = window.chrome || (window.chrome = {});
      var cur = ch.i18n;
      var wrap = function (v) {
        if (!v || typeof v !== 'object') return v;
        return Object.assign({}, v, { getUILanguage: function () { return cfg.uiLang; } });
      };
      cur = wrap(cur);
      Object.defineProperty(ch, 'i18n', { configurable: true, enumerable: true, get: function () { return cur; }, set: function (v) { cur = wrap(v); } });
    } catch (e) { }
    try {
      var ld = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'lang');
      if (ld && ld.set) {
        Object.defineProperty(HTMLElement.prototype, 'lang', {
          configurable: true, enumerable: ld.enumerable,
          get: function () { return ld.get.call(this); },
          set: function (v) { if (this === document.documentElement) v = cfg.uiLang; ld.set.call(this, v); },
        });
      }
      if (document.documentElement) document.documentElement.setAttribute('lang', cfg.uiLang);
    } catch (e) { }
  }

  // ---------- 3. 原生提示框 ----------
  ['alert', 'confirm', 'prompt'].forEach(function (fn) {
    var o = window[fn];
    if (typeof o !== 'function') return;
    window[fn] = function (msg) {
      var args = Array.prototype.slice.call(arguments);
      try { if (typeof msg === 'string') { var r = T.block(msg); if (r != null) args[0] = r; } } catch (e) { }
      return o.apply(this, args);
    };
  });

  // ---------- 4. 界面上写死的英文 ----------
  var SKIP = cfg.skip || null;
  var ATTRS = ['placeholder', 'title', 'aria-label', 'alt', 'aria-description', 'aria-placeholder', 'aria-roledescription'];
  var mine = new WeakMap();
  var skipped = function (el) { try { return !!(SKIP && el && el.closest(SKIP)); } catch (e) { return false; } };
  var trText = function (node) {
    var v = node.nodeValue;
    if (!v || mine.get(node) === v) return;
    var r = T.text(v);
    if (r == null || r === v) return;
    if (skipped(node.parentElement)) return;
    mine.set(node, r);
    node.nodeValue = r;
  };
  var trAttr = function (el, a) {
    var v = el.getAttribute(a);
    if (!v) return;
    var r = T.attr(v);
    if (r == null || r === v || skipped(el)) return;
    el.setAttribute(a, r);
  };
  var trHtml = function (el) {
    if (!cfg.html || el.childElementCount > 6) return;
    var t = el.textContent;
    if (!t || t.length > 600) return;
    var h = T.html(t);
    if (h != null && !skipped(el)) el.innerHTML = h;
  };
  var trEl = function (el) {
    for (var i = 0; i < ATTRS.length; i++) if (el.hasAttribute(ATTRS[i])) trAttr(el, ATTRS[i]);
    if (cfg.html && (el.tagName === 'P' || el.tagName === 'DIV' || el.tagName === 'SPAN' || el.tagName === 'LABEL')) trHtml(el);
  };
  var filter = {
    acceptNode: function (n) {
      if (n.nodeType === 1 && SKIP && n.matches(SKIP)) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  };
  var walk = function (root) {
    if (!root) return;
    if (root.nodeType === 3) { trText(root); return; }
    if (root.nodeType !== 1 && root.nodeType !== 11) return;
    if (root.nodeType === 1) { if (SKIP && root.matches(SKIP)) return; trEl(root); }
    var w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, filter);
    var n;
    while ((n = w.nextNode())) { if (n.nodeType === 3) trText(n); else trEl(n); }
  };
  var started = false;
  var start = function () {
    if (started || !document.body) return;
    if (!cfg.forceDom && !window.__APP_CONFIG__) return;
    started = true;
    try { if (document.title) { var tt = T.text(document.title); if (tt) document.title = tt; } } catch (e) { }
    walk(document.body);
    new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        var m = muts[i];
        try {
          if (m.type === 'characterData') trText(m.target);
          else if (m.type === 'attributes') trAttr(m.target, m.attributeName);
          else for (var j = 0; j < m.addedNodes.length; j++) walk(m.addedNodes[j]);
        } catch (e) { }
      }
    }).observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
  window.addEventListener('load', start);
}
