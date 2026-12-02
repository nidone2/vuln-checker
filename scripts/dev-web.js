'use strict';
// =====================================================================
// dev-web.js … 開発・確認用：アプリと同じ画面を、ふつうのブラウザで開く
//
//   配布するのは Electron のアプリ（npm start / npm run dist）です。
//   これは、ブラウザの開発者ツールで画面を調べたいとき用の、もう1つの入口です。
//   中身は同じ api.js を呼びます。127.0.0.1 でだけ待ち受けます。
//
//   起動：npm run dev:web        → http://127.0.0.1:8790/
//         npm run dev:web:test   （テストモード）
// =====================================================================

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { api, enableTestMode } = require('../src/main/api');
const vulndb = require('../src/main/lib/vulndb');

const ROOT = path.join(__dirname, '..');
const RENDERER = path.join(ROOT, 'src', 'renderer');
const PORT = Number((process.argv.find((a) => a.startsWith('--port=')) || '--port=8790').split('=')[1]);
if (process.argv.includes('--test-mode')) enableTestMode(ROOT);
vulndb.setUserDataDir(path.join(ROOT, '.userdata'));

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' };
const listeners = new Set(); // 進み具合を受け取る画面（Server-Sent Events）

function send(res, status, type, body) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(body);
}

http.createServer(async (req, res) => {
  const okHosts = [`127.0.0.1:${PORT}`, `localhost:${PORT}`];
  if (!okHosts.includes(String(req.headers.host))) return send(res, 403, 'text/plain', '403');
  if (req.headers.origin && !okHosts.map((h) => `http://${h}`).includes(req.headers.origin)) return send(res, 403, 'text/plain', '403');
  const url = new URL(req.url, 'http://x');

  if (url.pathname === '/api/progress') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.write(': ok\n\n');
    listeners.add(res);
    req.on('close', () => listeners.delete(res));
    return undefined;
  }
  if (url.pathname === '/api/call' && req.method === 'POST') {
    if (!String(req.headers['content-type']).startsWith('application/json')) return send(res, 415, 'text/plain', '415');
    const chunks = [];
    for await (const c of req) chunks.push(c);
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return send(res, 400, 'application/json', '{"error":"bad json"}'); }
    const name = String(body.name);
    if (!Object.prototype.hasOwnProperty.call(api, name)) return send(res, 404, 'application/json', JSON.stringify({ error: 'その操作はありません。' }));
    const progress = (m) => { for (const l of listeners) l.write(`data: ${JSON.stringify(m)}\n\n`); };
    try {
      return send(res, 200, 'application/json; charset=utf-8', JSON.stringify({ ok: await api[name](body.input || {}, progress) }));
    } catch (err) {
      if (!err.userFacing) console.error(err);
      return send(res, 200, 'application/json; charset=utf-8', JSON.stringify({ error: err.userFacing ? err.message : `内部エラー：${err.message}` }));
    }
  }
  if (req.method !== 'GET') return send(res, 405, 'text/plain', '405');
  const rel = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
  const file = path.normalize(path.join(RENDERER, rel));
  if (!file.startsWith(RENDERER + path.sep)) return send(res, 403, 'text/plain', '403');
  fs.readFile(file, (err, data) => (err ? send(res, 404, 'text/plain', '404') : send(res, 200, MIME[path.extname(file)] || 'application/octet-stream', data)));
}).listen(PORT, '127.0.0.1', () => {
  console.log(`開発用の画面：http://127.0.0.1:${PORT}/${process.argv.includes('--test-mode') ? '（テストモード）' : ''}`);
});
