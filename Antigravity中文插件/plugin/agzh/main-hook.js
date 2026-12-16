'use strict';
// Antigravity 中文插件 —— 主进程部分：菜单、托盘、对话框、通知、内置小页面，以及给页面的配置。
// 任何一步出错都只打日志，不影响 Antigravity 本身启动。
(function agzhMain() {
  const log = (...a) => { try { console.log('[中文插件]', ...a); } catch (e) { } };
  let electron, data, T, installSrc;
  try {
    electron = require('electron');
    const fs = require('fs');
    const path = require('path');
    data = JSON.parse(fs.readFileSync(path.join(__dirname, 'data.json'), 'utf8'));
    const makeTranslator = require('./core.js');
    T = makeTranslator({ exact: data.mainExact, patterns: data.mainPatterns });
    installSrc = fs.readFileSync(path.join(__dirname, 'page.js'), 'utf8')
      .replace('/*__CORE__*/null', () => makeTranslator.toString());
  } catch (e) {
    log('加载失败', e);
    return;
  }
  const { app, ipcMain, Menu, dialog, Notification } = electron;
  // 诊断信息：主进程里 globalThis.__agzh 可查看（不写入任何文件）
  const stats = { menu: 0, dialog: 0, notify: 0, page: 0, miss: new Set() };
  try { globalThis.__agzh = { version: data.version, stats }; } catch (e) { }
  const tr = (s, kind) => {
    if (typeof s !== 'string') return s;
    try {
      const r = T.block(s);
      if (r == null) { if (kind && /[A-Za-z]{2}/.test(s) && stats.miss.size < 500) stats.miss.add(kind + ': ' + s.slice(0, 120)); return s; }
      if (kind) stats[kind] = (stats[kind] || 0) + 1;
      return r;
    } catch (e) { return s; }
  };

  // 让 Chromium、日期格式等使用简体中文
  try { app.commandLine.appendSwitch('lang', data.settings.uiLang || 'zh-CN'); } catch (e) { log(e); }

  // ---- 菜单：只改显示出来的文字，程序内部仍按英文标签查找菜单项 ----
  try {
    const owner = (name) => {
      let p = Menu.prototype;
      while (p && !Object.prototype.hasOwnProperty.call(p, name)) p = Object.getPrototypeOf(p);
      return p;
    };
    for (const name of ['insertItem', 'insertCheckItem', 'insertRadioItem', 'insertSubMenu']) {
      const p = owner(name);
      if (!p || typeof p[name] !== 'function') continue;
      const orig = p[name];
      p[name] = function (pos, id, label, ...rest) { return orig.call(this, pos, id, tr(label, 'menu'), ...rest); };
    }
    for (const name of ['setSublabel', 'setToolTip']) {
      const p = owner(name);
      if (!p || typeof p[name] !== 'function') continue;
      const orig = p[name];
      p[name] = function (pos, text, ...rest) { return orig.call(this, pos, tr(text, 'menu'), ...rest); };
    }
  } catch (e) { log('菜单', e); }

  // ---- 对话框 ----
  try {
    const KEYS = ['title', 'message', 'detail', 'checkboxLabel', 'buttonLabel', 'nameFieldLabel', 'textContent'];
    const trOpts = (o) => {
      if (!o || typeof o !== 'object') return o;
      const r = Object.assign({}, o);
      for (const k of KEYS) if (typeof r[k] === 'string') r[k] = tr(r[k], 'dialog');
      if (Array.isArray(r.buttons)) r.buttons = r.buttons.map((b) => tr(b, 'dialog'));
      if (Array.isArray(r.filters)) r.filters = r.filters.map((f) => (f && typeof f.name === 'string' ? Object.assign({}, f, { name: tr(f.name) }) : f));
      return r;
    };
    for (const fn of ['showMessageBox', 'showMessageBoxSync', 'showOpenDialog', 'showOpenDialogSync', 'showSaveDialog', 'showSaveDialogSync']) {
      const orig = dialog[fn];
      if (typeof orig !== 'function') continue;
      dialog[fn] = function (a, b, ...rest) {
        if (b === undefined && a && typeof a === 'object' && !(typeof a.isDestroyed === 'function')) return orig.call(this, trOpts(a), ...rest);
        return orig.call(this, a, trOpts(b), ...rest);
      };
    }
    const origErr = dialog.showErrorBox;
    if (typeof origErr === 'function') dialog.showErrorBox = function (title, content) { return origErr.call(this, tr(title, 'dialog'), tr(content, 'dialog')); };
  } catch (e) { log('对话框', e); }

  // ---- 系统通知 ----
  try {
    const origShow = Notification && Notification.prototype.show;
    if (typeof origShow === 'function') {
      Notification.prototype.show = function (...a) {
        try { this.title = tr(this.title, 'notify'); this.body = tr(this.body, 'notify'); } catch (e) { }
        return origShow.apply(this, a);
      };
    }
  } catch (e) { log('通知', e); }

  // ---- 给主界面页面的配置（preload 同步读取） ----
  const fontCss = () => {
    const f = data.settings || {};
    if (!f.fontOverride) return '';
    const q = (list) => (list || []).map((n) => (/^(serif|sans-serif|monospace|system-ui|cursive|fantasy|ui-[a-z-]+)$/.test(n) ? n : JSON.stringify(n))).join(', ');
    let css = '';
    if (f.uiFonts && f.uiFonts.length) css += `:root, :root body, body[data-agy-font] { --font-sans: ${q(f.uiFonts)} !important; }\n`;
    if (f.monoFonts && f.monoFonts.length) css += `:root, :root body, body[data-agy-font] { --font-mono: ${q(f.monoFonts)} !important; }\n`;
    return css;
  };
  const pageCfg = {
    enabled: true,
    catalog: true,
    uiLang: (data.settings && data.settings.uiLang) || 'zh-CN',
    supplement: data.supplement,
    terms: data.terms,
    exact: data.webExact,
    attrOnly: data.attrOnly,
    patterns: data.webPatterns,
    skip: data.skipSelector,
    css: fontCss(),
  };
  try {
    ipcMain.on('agzh:config', (e) => { e.returnValue = pageCfg; });
  } catch (e) { log('配置通道', e); }

  // ---- 内置小页面（欢迎向导、SSH 提示、断线页、通行密钥等） ----
  try {
    const internalCfg = JSON.stringify({
      exact: data.mainExact, patterns: data.mainPatterns, html: data.elementHtml,
      forceDom: true, catalog: false, uiLang: null, skip: 'script,style,textarea,input,pre,code',
    });
    const script = `(${installSrc})(${internalCfg});`;
    app.on('web-contents-created', (_ev, wc) => {
      try {
        if (wc.getType && wc.getType() === 'webview') return;
        wc.on('dom-ready', () => {
          let url = '';
          try { url = wc.getURL(); } catch (e) { return; }
          // 应用自己的小页面都是 data:text/html；智能体浏览器、MCP 应用视图里的网页属于用户内容，不碰
          if (!/^data:text\/html/i.test(url)) return;
          try { if (/[\\/]Partitions[\\/](hub-browser-|agy-mcp-app-)/i.test((wc.session && wc.session.storagePath) || '')) return; } catch (e) { return; }
          stats.page++;
          wc.executeJavaScript(script, false).catch(() => { });
        });
      } catch (e) { }
    });
  } catch (e) { log('内置页面', e); }

  log('已加载');
  try {
    app.whenReady().then(() => setTimeout(() => {
      log(`已加载 v${data.version}：菜单 ${stats.menu} 项、对话框 ${stats.dialog} 项已翻译`);
    }, 15000)).catch(() => { });
  } catch (e) { }
})();
