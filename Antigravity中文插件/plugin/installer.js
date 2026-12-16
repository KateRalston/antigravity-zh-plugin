'use strict';
// Antigravity 中文插件 —— 安装 / 卸载程序
// 用法（通常由 .cmd 调用，借用 Antigravity.exe 自带的 Node 运行）：
//   installer.js install [--yes] [--no-launch] [--app-dir=路径]
//   installer.js uninstall [--yes] [--no-launch] [--app-dir=路径]
//   installer.js status [--app-dir=路径]
//   加 --gui 时用对话框提问和报错（MSI 安装包调用时使用）
process.noAsar = true;
const fs = (() => { try { return require('original-fs'); } catch (e) { return require('fs'); } })();
const path = require('path');
const crypto = require('crypto');
const cp = require('child_process');

const args = process.argv.slice(2);
const MODE = (args.find((a) => !a.startsWith('--')) || 'install').toLowerCase();
const flag = (name) => args.includes('--' + name);
const opt = (name) => { const a = args.find((x) => x.startsWith('--' + name + '=')); return a ? a.slice(name.length + 3) : null; };
const YES = flag('yes');
const GUI = flag('gui');
const PLUGIN_DIR = __dirname;
const PKG_DIR = path.dirname(PLUGIN_DIR);
const MARK_MAIN = '/*agzh*/';
const MARK_BEGIN = '\n/*agzh-begin*/';
const MARK_END = '/*agzh-end*/\n';
const BACKUP_SUFFIX = '.agzh-backup';

const say = (s = '') => process.stdout.write(s + '\n');
const fail = (s) => { say(''); say('✗ ' + s); process.exitCode = 1; if (GUI) msgbox(s, 'OK', 'Error'); };

// 弹出 Windows 对话框，返回按下的按钮（Yes / No / OK）
function msgbox(text, buttons, icon) {
  const ps = 'Add-Type -AssemblyName System.Windows.Forms;' +
    '[System.Windows.Forms.MessageBox]::Show($env:AGZH_MSG,$env:AGZH_TITLE,' +
    '[System.Windows.Forms.MessageBoxButtons]$env:AGZH_BTN,[System.Windows.Forms.MessageBoxIcon]$env:AGZH_ICON,' +
    "'Button1',[System.Windows.Forms.MessageBoxOptions]::DefaultDesktopOnly)";
  try {
    const env = Object.assign({}, process.env, { AGZH_MSG: text, AGZH_TITLE: 'Antigravity 中文插件', AGZH_BTN: buttons, AGZH_ICON: icon });
    const r = cp.spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { env, windowsHide: true, encoding: 'utf8' });
    return String(r.stdout || '').trim();
  } catch (e) { return ''; }
}

// ---------------- 找到 Antigravity ----------------
function findAppDir() {
  const cands = [
    opt('app-dir'),
    process.env.AGZH_APP_DIR,
    path.dirname(process.execPath),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs', 'Antigravity'),
    process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Antigravity'),
  ].filter(Boolean);
  for (const d of cands) {
    if (fs.existsSync(path.join(d, 'resources', 'app.asar')) && fs.existsSync(path.join(d, 'Antigravity.exe'))) return path.resolve(d);
  }
  return null;
}

// ---------------- ASAR 读写 ----------------
function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
function integrityOf(buf) {
  const BS = 4 * 1024 * 1024;
  const blocks = [];
  for (let i = 0; i < buf.length; i += BS) blocks.push(sha256(buf.subarray(i, Math.min(i + BS, buf.length))));
  return { algorithm: 'SHA256', hash: sha256(buf), blockSize: BS, blocks };
}
function openAsar(file) {
  const fd = fs.openSync(file, 'r');
  const head = Buffer.alloc(16);
  fs.readSync(fd, head, 0, 16, 0);
  const headerSize = head.readUInt32LE(4);
  const jsonLen = head.readUInt32LE(12);
  if (head.readUInt32LE(0) !== 4 || jsonLen <= 0 || jsonLen > headerSize) throw new Error('app.asar 格式无法识别');
  const json = Buffer.alloc(jsonLen);
  fs.readSync(fd, json, 0, jsonLen, 16);
  return { file, fd, header: JSON.parse(json.toString('utf8')), base: 8 + headerSize };
}
function closeAsar(a) { try { fs.closeSync(a.fd); } catch (e) { } }
function entryAt(header, p) {
  let n = header;
  for (const part of p.split('/')) { if (!n || !n.files || !n.files[part]) return null; n = n.files[part]; }
  return n;
}
function readFile(a, p) {
  const e = entryAt(a.header, p);
  if (!e || e.files || e.unpacked || e.link) throw new Error('app.asar 中找不到 ' + p);
  const b = Buffer.alloc(e.size);
  if (e.size) fs.readSync(a.fd, b, 0, e.size, a.base + Number(e.offset));
  return b;
}
// changes: { 'dist/x.js': Buffer | null }
function writeAsar(a, changes, outFile) {
  const header = JSON.parse(JSON.stringify(a.header));
  const fresh = new Map();
  for (const [p, buf] of Object.entries(changes)) {
    const parts = p.split('/');
    let n = header;
    for (let i = 0; i < parts.length - 1; i++) {
      n.files = n.files || {};
      if (!n.files[parts[i]]) { if (buf === null) { n = null; break; } n.files[parts[i]] = { files: {} }; }
      n = n.files[parts[i]];
    }
    if (!n) continue;
    const name = parts[parts.length - 1];
    if (buf === null) { if (n.files) delete n.files[name]; continue; }
    const entry = { size: buf.length, offset: '0', integrity: integrityOf(buf) };
    const old = n.files[name];
    if (old && old.executable) entry.executable = true;
    n.files[name] = entry;
    fresh.set(entry, buf);
  }
  // 依次分配新偏移
  const plan = [];
  let off = 0;
  (function walk(n) {
    for (const k of Object.keys(n.files || {})) {
      const e = n.files[k];
      if (e.files) { walk(e); continue; }
      if (e.unpacked || e.link) continue;
      const src = fresh.has(e) ? fresh.get(e) : { offset: Number(e.offset), size: e.size };
      e.offset = String(off);
      plan.push(src);
      off += e.size;
    }
  })(header);
  const json = Buffer.from(JSON.stringify(header), 'utf8');
  const pad = (4 - (json.length % 4)) % 4;
  const hp = Buffer.alloc(8 + json.length + pad);
  hp.writeUInt32LE(4 + json.length + pad, 0);
  hp.writeUInt32LE(json.length, 4);
  json.copy(hp, 8);
  const sp = Buffer.alloc(8);
  sp.writeUInt32LE(4, 0);
  sp.writeUInt32LE(hp.length, 4);
  const out = fs.openSync(outFile, 'w');
  try {
    fs.writeSync(out, sp);
    fs.writeSync(out, hp);
    const chunk = Buffer.alloc(1024 * 1024);
    for (const src of plan) {
      if (Buffer.isBuffer(src)) { if (src.length) fs.writeSync(out, src); continue; }
      let left = src.size, pos = a.base + src.offset;
      while (left > 0) {
        const n = fs.readSync(a.fd, chunk, 0, Math.min(chunk.length, left), pos);
        if (n <= 0) throw new Error('读取 app.asar 时意外结束');
        fs.writeSync(out, chunk, 0, n);
        left -= n; pos += n;
      }
    }
  } finally {
    fs.closeSync(out);
  }
}

// ---------------- 打补丁 / 去补丁 ----------------
function isPatched(a) { return !!entryAt(a.header, 'dist/agzh'); }

function unpatchedSources(a) {
  let main = readFile(a, 'dist/main.js').toString('utf8');
  let pre = readFile(a, 'dist/preload.js').toString('utf8');
  main = main.split('\n').filter((l) => !l.startsWith(MARK_MAIN)).join('\n');
  const b = pre.indexOf(MARK_BEGIN);
  if (b >= 0) {
    const e = pre.indexOf(MARK_END, b);
    pre = pre.slice(0, b) + (e >= 0 ? pre.slice(e + MARK_END.length) : '');
  }
  return { main, pre };
}

function loadSettings() {
  const data = JSON.parse(fs.readFileSync(path.join(PLUGIN_DIR, 'agzh', 'data.json'), 'utf8'));
  const file = path.join(PKG_DIR, '设置.json');
  if (fs.existsSync(file)) {
    try {
      const raw = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
      const s = JSON.parse(raw);
      if (typeof s['替换界面字体'] === 'boolean') data.settings.fontOverride = s['替换界面字体'];
      if (Array.isArray(s['界面字体'])) data.settings.uiFonts = s['界面字体'].filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim());
      if (Array.isArray(s['代码字体'])) data.settings.monoFonts = s['代码字体'].filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim());
      say('  已读取 设置.json');
    } catch (e) {
      say('  ⚠ 设置.json 格式有误，已改用默认设置：' + e.message);
    }
  }
  return data;
}

function buildPatch(a) {
  const { main, pre } = unpatchedSources(a);
  const read = (f) => fs.readFileSync(path.join(PLUGIN_DIR, 'agzh', f), 'utf8');
  const core = read('core.js');
  const page = read('page.js');
  const hook = read('main-hook.js');
  const data = loadSettings();
  // 页面端函数：把翻译核心内嵌进去（必须用函数替换，避免 $& 之类被误解析）
  const coreFn = core.slice(core.indexOf('function agzhMakeTranslator'), core.lastIndexOf('if (typeof module'));
  const installSrc = page.replace('/*__CORE__*/null', () => coreFn.trim());
  // main.js：在 "use strict"; 后面插入一行
  const lines = main.split('\n');
  const at = /^\s*["']use strict["'];?\s*$/.test(lines[0]) ? 1 : 0;
  lines.splice(at, 0, MARK_MAIN + "try{require('./agzh/main-hook.js')}catch(e){console.error('[中文插件]',e)}");
  // preload.js：末尾追加
  const snippet = MARK_BEGIN + '\n;(function () {\n' +
    '  try {\n' +
    "    var electron = require('electron');\n" +
    "    var cfg = electron.ipcRenderer.sendSync('agzh:config');\n" +
    '    if (!cfg || !cfg.enabled) return;\n' +
    '    var install = ' + installSrc.trim() + ';\n' +
    '    if (cfg.css) {\n' +
    "      var addCss = function () { try { electron.webFrame.insertCSS(cfg.css); } catch (e) { } };\n" +
    "      if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', addCss); else addCss();\n" +
    '    }\n' +
    "    if (electron.contextBridge && typeof electron.contextBridge.executeInMainWorld === 'function') {\n" +
    '      electron.contextBridge.executeInMainWorld({ func: install, args: [cfg] });\n' +
    '    } else {\n' +
    "      electron.webFrame.executeJavaScript('(' + install.toString() + ')(' + JSON.stringify(cfg) + ')');\n" +
    '    }\n' +
    "  } catch (e) { console.error('[中文插件] 预加载失败', e); }\n" +
    '})();\n' + MARK_END;
  return {
    'dist/main.js': Buffer.from(lines.join('\n'), 'utf8'),
    'dist/preload.js': Buffer.from(pre + snippet, 'utf8'),
    'dist/agzh/main-hook.js': Buffer.from(hook, 'utf8'),
    'dist/agzh/core.js': Buffer.from(core, 'utf8'),
    'dist/agzh/page.js': Buffer.from(page, 'utf8'),
    'dist/agzh/data.json': Buffer.from(JSON.stringify(data), 'utf8'),
  };
}

function buildUnpatch(a) {
  const { main, pre } = unpatchedSources(a);
  return { 'dist/main.js': Buffer.from(main, 'utf8'), 'dist/preload.js': Buffer.from(pre, 'utf8'), 'dist/agzh': null };
}

// ---------------- 进程 ----------------
function runningProcesses(appDir) {
  const exe = path.join(appDir, 'Antigravity.exe').toLowerCase();
  const ps = "Get-CimInstance Win32_Process -Filter \"Name='Antigravity.exe'\" | ForEach-Object { '' + $_.ProcessId + '|' + $_.ParentProcessId + '|' + $_.ExecutablePath }";
  let out = '';
  try {
    out = cp.execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  } catch (e) { return null; }
  const list = [];
  for (const line of out.split(/\r?\n/)) {
    const [pid, ppid, p] = line.trim().split('|');
    if (!pid || +pid === process.pid) continue;
    if ((p || '').toLowerCase() !== exe) continue;
    list.push({ pid: +pid, ppid: +ppid });
  }
  return list;
}
function ask(q) {
  if (YES) { say(q + 'Y（已用 --yes 自动确认）'); return true; }
  if (GUI) {
    const r = msgbox('Antigravity 正在运行。需要先关闭它才能继续，正在运行的智能体和后台任务会被中断。\n\n现在关闭 Antigravity 吗？', 'YesNo', 'Question');
    say(q + (r === 'Yes' ? 'Y' : 'N'));
    return r === 'Yes';
  }
  process.stdout.write(q);
  try {
    const buf = Buffer.alloc(64);
    const n = fs.readSync(0, buf, 0, 64, null);
    return /^\s*(y|yes|是|好)/i.test(buf.slice(0, n).toString('utf8'));
  } catch (e) {
    say('');
    return null;
  }
}
const sleep = (ms) => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch (e) { } };

function ensureClosed(appDir) {
  let procs = runningProcesses(appDir);
  if (procs === null) { say('  ⚠ 无法检查 Antigravity 是否在运行，继续尝试。'); return { ok: true, wasRunning: false }; }
  if (!procs.length) return { ok: true, wasRunning: false };
  say('');
  say(`检测到 Antigravity 正在运行（${procs.length} 个进程）。`);
  say('需要先完全退出它才能继续。退出会中断正在运行的智能体和后台任务。');
  const yes = ask('现在由我关闭 Antigravity 吗？输入 Y 回车确认，其他任意键取消：');
  if (!yes) {
    fail(yes === null ? '无法读取输入。请先手动退出 Antigravity（包括托盘图标），再重新运行。' : '已取消。请先手动退出 Antigravity（包括托盘图标），再重新运行。');
    return { ok: false };
  }
  const pids = new Set(procs.map((p) => p.pid));
  const roots = procs.filter((p) => !pids.has(p.ppid)).map((p) => p.pid);
  for (const pid of roots.length ? roots : [...pids]) {
    try { cp.execFileSync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); } catch (e) { }
  }
  for (let i = 0; i < 40; i++) {
    procs = runningProcesses(appDir) || [];
    if (!procs.length) break;
    sleep(500);
  }
  if (procs.length) { fail('Antigravity 没能完全退出，请手动退出后重试。'); return { ok: false }; }
  sleep(800);
  say('  已关闭 Antigravity。');
  return { ok: true, wasRunning: true };
}

function launch(appDir) {
  if (flag('no-launch')) return;
  const env = Object.assign({}, process.env);
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.AGZH_APP_DIR;
  try {
    const child = cp.spawn(path.join(appDir, 'Antigravity.exe'), [], { detached: true, stdio: 'ignore', env, cwd: appDir });
    child.unref();
    say('  已重新启动 Antigravity。');
  } catch (e) {
    say('  ⚠ 自动启动失败，请手动打开 Antigravity。');
  }
}

function replaceFile(tmp, target) {
  for (let i = 0; i < 10; i++) {
    try { fs.renameSync(tmp, target); return; } catch (e) { if (i === 9) throw e; sleep(500); }
  }
}

function verify(file, expectPatched) {
  const a = openAsar(file);
  try {
    if (isPatched(a) !== expectPatched) throw new Error('校验失败：补丁状态不符');
    const main = readFile(a, 'dist/main.js').toString('utf8');
    const pre = readFile(a, 'dist/preload.js').toString('utf8');
    if (expectPatched) {
      if (!main.includes(MARK_MAIN) || !pre.includes(MARK_BEGIN.trim())) throw new Error('校验失败：注入代码缺失');
      JSON.parse(readFile(a, 'dist/agzh/data.json').toString('utf8'));
      new Function(pre); // 语法检查
    } else if (main.includes(MARK_MAIN) || pre.includes(MARK_BEGIN.trim())) {
      throw new Error('校验失败：仍残留注入代码');
    }
    // 抽查原有文件仍可读
    readFile(a, 'package.json');
  } finally { closeAsar(a); }
}

// ---------------- 主流程 ----------------
function main() {
  say('==============================================');
  say('  Antigravity 中文插件');
  say('==============================================');
  const appDir = findAppDir();
  if (!appDir) { fail('没有找到 Antigravity 的安装目录。可以用 --app-dir=安装目录 指定。'); return; }
  const asarFile = path.join(appDir, 'resources', 'app.asar');
  const backup = asarFile + BACKUP_SUFFIX;
  let a = openAsar(asarFile);
  let version = '?';
  try { version = JSON.parse(readFile(a, 'package.json').toString('utf8')).version; } catch (e) { }
  const patched = isPatched(a);
  closeAsar(a);
  say(`安装位置：${appDir}`);
  say(`Antigravity 版本：${version}`);
  say(`中文插件：${patched ? '已安装' : '未安装'}`);
  if (MODE === 'status') return;
  if (MODE !== 'install' && MODE !== 'uninstall') { fail('未知操作：' + MODE); return; }
  if (MODE === 'uninstall' && !patched) {
    if (fs.existsSync(backup)) { try { fs.unlinkSync(backup); } catch (e) { } }
    say('');
    say('中文插件没有安装，无需卸载。');
    return;
  }

  const closed = ensureClosed(appDir);
  if (!closed.ok) return;

  const tmp = asarFile + '.agzh-tmp';
  a = openAsar(asarFile);
  try {
    if (MODE === 'install') {
      if (!patched) {
        say('  正在备份原始文件…');
        fs.copyFileSync(asarFile, backup);
      }
      say('  正在写入中文插件…');
      writeAsar(a, buildPatch(a), tmp);
    } else {
      say('  正在移除中文插件…');
      writeAsar(a, buildUnpatch(a), tmp);
    }
  } catch (e) {
    closeAsar(a);
    try { fs.unlinkSync(tmp); } catch (x) { }
    fail('处理失败：' + (e && e.message));
    return;
  }
  closeAsar(a);
  try {
    verify(tmp, MODE === 'install');
    replaceFile(tmp, asarFile);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch (x) { }
    if (MODE === 'uninstall' && fs.existsSync(backup)) {
      say('  去补丁失败，改为从备份恢复…');
      fs.copyFileSync(backup, asarFile);
    } else {
      fail('写入失败，原文件未改动：' + (e && e.message));
      return;
    }
  }
  if (MODE === 'uninstall' && fs.existsSync(backup)) { try { fs.unlinkSync(backup); } catch (e) { } }
  say('');
  say(MODE === 'install' ? '✓ 安装完成。启动 Antigravity 即可看到中文界面。' : '✓ 已卸载，Antigravity 恢复为原版。');
  if (MODE === 'install') say('  提示：Antigravity 每次自动更新后会还原成英文，重新运行“安装中文插件.cmd”即可。');
  if (GUI) msgbox(MODE === 'install' ? '中文插件已安装。' + (closed.wasRunning ? '' : '打开 Antigravity 即可看到中文界面。') + '\n\nAntigravity 自动更新后会变回英文，到“开始”菜单运行“重新应用 Antigravity 中文插件”即可。' : '中文插件已卸载，Antigravity 已恢复为原版。', 'OK', 'Information');
  if (closed.wasRunning) launch(appDir);
}

if (require.main === module) {
  try { main(); } catch (e) { fail('出现意外错误：' + (e && e.stack || e)); }
} else {
  module.exports = { openAsar, closeAsar, readFile, writeAsar, buildPatch, buildUnpatch, isPatched, verify };
}
