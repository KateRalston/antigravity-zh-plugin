(() => {
  const out = {};
  out.url = location.href.replace(/#.*/, '');
  out.lang = document.documentElement.lang;
  out.ui = window.chrome && window.chrome.i18n && window.chrome.i18n.getUILanguage && window.chrome.i18n.getUILanguage();
  out.installed = !!window.__agzhInstalled;
  out.font = document.body && getComputedStyle(document.body).fontFamily.slice(0, 200);
  out.navLang = navigator.language;
  out.title = document.title;
  const skip = '[data-markdown-root],[data-markdown-scope],pre,code,textarea,input,.monaco-editor,.xterm';
  const eng = new Map();
  if (document.body) {
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      const v = n.nodeValue.trim();
      if (!/[A-Za-z]{2,}/.test(v) || /[\u4e00-\u9fff]/.test(v)) continue;
      const el = n.parentElement;
      if (!el || el.closest(skip) || !el.getClientRects().length) continue;
      eng.set(v.slice(0, 80), (eng.get(v.slice(0, 80)) || 0) + 1);
    }
  }
  out.englishVisible = [...eng.entries()].slice(0, 120).map(([k, c]) => c > 1 ? k + ' ×' + c : k);
  const attrs = new Set();
  document.querySelectorAll('[aria-label],[title],[placeholder]').forEach((el) => { for (const a of ['aria-label', 'title', 'placeholder']) { const v = el.getAttribute(a); if (v && /[A-Za-z]{3,}/.test(v) && !/[\u4e00-\u9fff]/.test(v)) attrs.add(a + ': ' + v.slice(0, 60)); } });
  out.englishAttrs = [...attrs].slice(0, 80);
  const cn = (document.body ? document.body.innerText : '').match(/[\u4e00-\u9fff]/g);
  out.cjkChars = cn ? cn.length : 0;
  return out;
})()
