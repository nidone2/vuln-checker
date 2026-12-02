'use strict';
// =====================================================================
// dummy-servers.js … テスト用のダミーサーバ（ログイン画面「もどき」）
//
//   本物のサイトでテストしないために、自分のPCの中だけに偽の画面を立てます。
//   127.0.0.11〜17（どれも「自分自身」を表す住所）でだけ待ち受けるので、
//   他のPCからは見えません。どの画面もログインの受け付けはしません。
//
//   起動：npm run dummy   （テストモードのアプリ・npm test から使います）
//   証明書は dummy/certs（テスト専用。scripts/make-test-certs.js が自動で作る）
// =====================================================================

const https = require('node:https');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const CERT_DIR = path.join(__dirname, 'certs');
// 古いTLSを受け付ける設定（Node＝OpenSSL では SECLEVEL=0 が必要、アプリ＝BoringSSL では不要）
const OLD_TLS = /^[1-9]/.test(String(process.versions.openssl || '')) ? { ciphers: 'DEFAULT@SECLEVEL=0' } : {};
function cert(name) {
  return { key: fs.readFileSync(path.join(CERT_DIR, `${name}.key`)), cert: fs.readFileSync(path.join(CERT_DIR, `${name}.pem`)) };
}

function page(title, inner) {
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>${title}</title></head>
<body style="font-family:sans-serif;max-width:520px;margin:40px auto">
<p style="background:#fde68a;padding:8px">これは 脆弱性チェッカー の動作確認用ダミー画面です（本物の製品ではありません）</p>
${inner}
</body></html>`;
}
function send(res, status, headers, body) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', ...headers });
  res.end(body);
}
function redirect(res, location) {
  res.writeHead(302, { Location: location });
  res.end();
}
const loginForm = (action, button = 'ログイン') => `<form action="${action}" method="post">
  <label>ユーザー名 <input name="username"></label><br>
  <label>パスワード <input type="password" name="password"></label><br>
  <button>${button}</button></form>`;

// ---------------------------------------------------------------------
// ダミーの一覧（host はテストモードでの名前。ip:port で待ち受ける）
// ---------------------------------------------------------------------
const DUMMIES = [
  {
    host: 'vpn.example.test', ip: '127.0.0.11', port: 443, cert: 'localhost-ok', tls: {},
    name: 'Fortinet風VPN（設定は良好・バージョンは外から見えない）',
    handle(req, res) {
      if (req.url === '/') return redirect(res, '/remote/login?lang=ja');
      if (req.url.startsWith('/remote/login')) {
        return send(res, 200, { 'Set-Cookie': 'SVPNCOOKIE=; path=/; secure; httponly', 'Strict-Transport-Security': 'max-age=31536000' },
          page('SSL-VPN ログイン', `<link rel="stylesheet" href="/css/ftnt-fortinet-grid.css"><h1>SSL-VPN（Fortinet風ダミー）</h1>${loginForm('/remote/logincheck')}`));
      }
      return send(res, 404, {}, '404');
    },
  },
  {
    host: 'vpn2.example.test', ip: '127.0.0.12', port: 10443, cert: 'selfsigned', tls: { minVersion: 'TLSv1', ...OLD_TLS },
    name: 'SonicWall SMA風VPN（古いTLS・自己署名・古いバージョンが見える）',
    handle(req, res) {
      if (req.url === '/') return redirect(res, '/cgi-bin/welcome');
      if (req.url.startsWith('/cgi-bin/welcome')) {
        return send(res, 200, { Server: 'SonicWALL SSL-VPN Web Server', 'X-Powered-By': 'PHP/5.6.40' },
          page('Virtual Office', `<h1>Virtual Office（SonicWall風ダミー）</h1>${loginForm('/cgi-bin/userLogin')}<footer>SMA 100 Series Firmware Version: 10.2.0.2-20sv</footer>`));
      }
      return send(res, 404, {}, '404');
    },
  },
  {
    host: 'old-vpn.example.test', ip: '127.0.0.13', port: 443, cert: 'expired', tls: {},
    name: 'Ivanti風（管理画面が外から見える・証明書の期限切れ）',
    handle(req, res) {
      if (req.url === '/') return redirect(res, '/dana-na/auth/url_admin/welcome.cgi');
      if (req.url.startsWith('/dana-na/auth/url_admin/')) {
        return send(res, 200, { 'Set-Cookie': 'DSSignInURL=/admin/; path=/; secure' },
          page('Ivanti Connect Secure - 管理者ログイン', `<h1>Ivanti Connect Secure 管理者ログイン（Ivanti風ダミー）</h1>${loginForm('/dana-na/auth/url_admin/login.cgi', 'サインイン')}`));
      }
      return send(res, 404, {}, '404');
    },
  },
  {
    host: 'www.example.test', ip: '127.0.0.14', port: 443, cert: 'localhost-ok', tls: {},
    name: '会社のWebサイト（CDN経由）',
    handle(req, res) {
      // 管理画面のURL確認のテスト用：/admin/ は誰でも開ける、/secure-admin/ は断る
      if (req.url.startsWith('/admin')) return send(res, 200, {}, page('管理画面ログイン', `<h1>サイト管理画面（ダミー）</h1>${loginForm('/admin/login')}`));
      if (req.url.startsWith('/secure-admin')) return send(res, 403, {}, '403 Forbidden');
      return send(res, 200, { Server: 'cloudflare', 'CF-RAY': '0123456789abcdef-NRT', 'Strict-Transport-Security': 'max-age=31536000' },
        page('株式会社テスト', '<h1>株式会社テスト（ダミー）</h1><p>会社案内のページです。</p>'));
    },
  },
  {
    host: 'www.example.test', ip: '127.0.0.14', port: 80, plain: true,
    name: '会社のWebサイト（http → https へ転送）',
    handle(req, res) { return redirect(res, `https://www.example.test${req.url}`); },
  },
  {
    host: 'shop.example.test', ip: '127.0.0.16', port: 443, cert: 'localhost-ok', tls: {},
    name: 'ネットショップA（CAPTCHAあり・ヘッダ設定あり）',
    handle(req, res) {
      return send(res, 200, {
        Server: 'cloudflare', 'CF-RAY': '0123456789abcdef-NRT', 'Strict-Transport-Security': 'max-age=31536000',
        'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'", 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff',
      }, page('会員ログイン | テストストア', `<h1>会員ログイン（CAPTCHAありのダミー）</h1>
<form action="/login" method="post"><label>メール <input name="email"></label><br><label>パスワード <input type="password" name="password"></label><br>
<div class="cf-turnstile" data-sitekey="dummy">（ここにCAPTCHAが出る想定）</div><button>ログイン</button></form>`));
    },
  },
  {
    host: 'shop2.example.test', ip: '127.0.0.17', port: 443, cert: 'mismatch', tls: {},
    name: 'ネットショップB（CAPTCHAなし・ヘッダ不足・証明書の名前違い）',
    handle(req, res) {
      return send(res, 200, { Server: 'Apache/2.4.29 (Ubuntu)', 'X-Powered-By': 'PHP/7.2.24' },
        page('ログイン | テストストア2', `<h1>会員ログイン（CAPTCHAなしのダミー）</h1>${loginForm('/login')}`));
    },
  },
];

function startDummies() {
  return Promise.all(DUMMIES.map((d) => new Promise((resolve, reject) => {
    const handler = (req, res) => {
      if (req.method !== 'GET') return send(res, 405, {}, 'ダミーなのでログインは受け付けません');
      d.handle(req, res);
    };
    const server = d.plain ? http.createServer(handler) : https.createServer({ ...cert(d.cert), ...d.tls }, handler);
    // すでに同じ場所で動いていたら（npm run dummy などで起動済み）、それを使うので飛ばす
    server.once('error', (err) => (err.code === 'EADDRINUSE' ? resolve(null) : reject(err)));
    server.listen(d.port, d.ip, () => resolve({ ...d, server, url: `${d.plain ? 'http' : 'https'}://${d.host}:${d.port}/` }));
  }))).then((list) => list.filter(Boolean));
}

if (require.main === module) {
  startDummies().then((list) => {
    console.log('テスト用ダミーサーバを起動しました（Ctrl + C で終了）');
    console.log('アプリは「npm run start:test」で起動し、ドメインに example.test を入力してください。\n');
    if (!list.length) console.log('（すべて起動済みでした）');
    for (const d of list) console.log(`  ${d.ip}:${String(d.port).padEnd(6)} ${d.host.padEnd(22)} ${d.name}`);
  }).catch((err) => {
    console.error('起動できませんでした：', err.message);
    process.exit(1);
  });
}

module.exports = { startDummies, DUMMIES };
