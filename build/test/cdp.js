// 用 Chrome 调试协议检查测试实例：node cdp.js <port> [表达式文件]
const port = process.argv[2] || 9339;
const exprFile = process.argv[3];
const fs = require('fs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  let list = null;
  for (let i = 0; i < 90 && !list; i++) {
    try { list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); } catch (e) { await sleep(1000); }
  }
  if (!list) { console.log('无法连接调试端口'); return; }
  console.log(list.map((t) => `${t.type}\t${t.url.slice(0, 120)}\t${t.title}`).join('\n'));
  if (!exprFile) return;
  const expr = fs.readFileSync(exprFile, 'utf8');
  for (const t of list.filter((t) => t.type === 'page' && t.webSocketDebuggerUrl)) {
    const ws = new WebSocket(t.webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    const res = await new Promise((r) => {
      ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 1) r(d); };
      ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true, awaitPromise: true } }));
    });
    console.log('=====', t.url.slice(0, 100));
    const v = res.result && res.result.result;
    console.log(v && v.value !== undefined ? (typeof v.value === 'string' ? v.value : JSON.stringify(v.value, null, 1)) : JSON.stringify(res).slice(0, 2000));
    ws.close();
  }
})();
