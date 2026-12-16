// node hub.js <port> <exprFile|-e expr> : evaluate in the Hub page only
const fs = require('fs');
const [port, a, b] = process.argv.slice(2);
const expr = a === '-e' ? b : fs.readFileSync(a, 'utf8');
(async () => {
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const t = list.find((x) => x.type === 'page' && /^http:\/\/127\.0\.0\.1:\d+\//.test(x.url));
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  const r = await new Promise((res) => { ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 1) res(d); }; ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true, awaitPromise: true } })); });
  const v = r.result && r.result.result;
  console.log(v && v.value !== undefined ? (typeof v.value === 'string' ? v.value : JSON.stringify(v.value, null, 1)) : JSON.stringify(r).slice(0, 1500));
  ws.close();
})();
