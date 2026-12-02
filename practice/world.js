'use strict';
// =====================================================================
// world.js … 練習用の架空の会社「テスト商事」を「動かす」部分
//   - startCompany()  … company.js に書いた Web サーバ・待ち受けを起動する
//   - ensureStarted() … まだ起動していなければ起動する（アプリは tesuto-shoji.test を探したときに呼ぶ）
//   - providers       … 作り物の公開データ（証明書の記録・名前解決・InternetDB）
//   - isPracticeName / isPracticeIp … 練習用の会社の名前・IPか
//   テスト商事のアドレスを入れたときは、本物の公開サービスや本物の会社には一切問い合わせません。
// =====================================================================

const https = require('node:https');
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const { DOMAIN, HOSTS } = require('./company');

const CERT_DIR = path.join(__dirname, '..', 'dummy', 'certs');
const cert = (name) => ({ key: fs.readFileSync(path.join(CERT_DIR, `${name}.key`)), cert: fs.readFileSync(path.join(CERT_DIR, `${name}.pem`)) });
// 古いTLSを受け付ける設定（Node＝OpenSSL では SECLEVEL=0 が必要、アプリ＝BoringSSL では不要）
const OLD_TLS = /^[1-9]/.test(String(process.versions.openssl || '')) ? { minVersion: 'TLSv1', ciphers: 'DEFAULT@SECLEVEL=0' } : { minVersion: 'TLSv1' };

// 1つのサーバを起動する。すでに使われている場所なら飛ばす（null を返す）
function listen(server, port, ip) {
  return new Promise((resolve, reject) => {
    server.once('error', (err) => (['EADDRINUSE', 'EACCES'].includes(err.code) ? resolve(null) : reject(err)));
    server.listen(port, ip, () => resolve(server));
  });
}

async function startCompany() {
  const started = [];
  const skipped = [];
  for (const [name, h] of Object.entries(HOSTS)) {
    if (!h.ip) continue;
    for (const [port, w] of Object.entries(h.web || {})) {
      const handler = (req, res) => {
        if (req.method !== 'GET') { // ログインなどは一切受け付けない
          res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
          return res.end('演習用のダミーなので受け付けません');
        }
        const r = w.handle(req.url);
        res.writeHead(r.status, r.headers);
        res.end(r.body);
      };
      const server = w.plain ? http.createServer(handler) : https.createServer({ ...cert(w.cert), ...(w.oldTls ? OLD_TLS : {}) }, handler);
      const s = await listen(server, Number(port), h.ip);
      (s ? started : skipped).push({ name, ip: h.ip, port: Number(port), server: s, kind: w.plain ? 'http' : 'https' });
    }
    for (const [port, banner] of Object.entries(h.banners || {})) {
      // つながったら名乗るだけの入口（データベースやリモートデスクトップの「入口がある」ことの再現）
      const server = net.createServer((sock) => { sock.on('error', () => {}); sock.end(banner); });
      const s = await listen(server, Number(port), h.ip);
      (s ? started : skipped).push({ name, ip: h.ip, port: Number(port), server: s, kind: 'tcp' });
    }
  }
  return { started, skipped, close: () => started.forEach((x) => x.server.close()) };
}

// ---------------------------------------------------------------------
// 作り物の公開データ（discover.js の providers と同じ形）
// ---------------------------------------------------------------------
const byIp = Object.fromEntries(Object.values(HOSTS).filter((h) => h.ip).map((h) => [h.ip, h]));

const providers = {
  allowPrivate: true, // 127.x を「社内用」とみなさない（演習のため）
  async ctNames(domain) {
    if (domain !== DOMAIN) return { source: 'テスト商事の作り物の記録（このPCの中）', names: [], truncated: '' };
    return { source: 'テスト商事の作り物の記録（このPCの中）', truncated: '', names: [DOMAIN, ...Object.keys(HOSTS)].map((name) => ({ name, lastCertUntil: '2027-03-31' })) };
  },
  async resolve(name) {
    const h = HOSTS[name];
    if (name === DOMAIN) return ['127.0.0.27']; // ドメインそのものはホームページと同じ
    if (!h || !h.ip) throw Object.assign(new Error('not found'), { code: 'ENOTFOUND' });
    return [h.ip];
  },
  async internetdb(ip) {
    const h = byIp[ip];
    if (!h) return null;
    return { ip, ports: h.ports, cpes: h.cpes || [], tags: h.tags || [], vulns: h.vulns || [], hostnames: [] };
  },
  async cname(name) {
    return (HOSTS[name] && HOSTS[name].cname) || null;
  },
};

// 別名の登録の行き先が、練習用の委託先「配信プロ」なら、そのドメインを返す
function vendorOf(target) {
  return /(^|\.)haishin-pro\.test\.?$/.test(String(target || '')) ? 'haishin-pro.test（配信プロ）' : '';
}

// 練習用の会社の名前か（tesuto-shoji.test と、その下の名前）
function isPracticeName(name) {
  const n = String(name || '').toLowerCase().replace(/\.$/, '');
  return n === DOMAIN || n.endsWith(`.${DOMAIN}`);
}
// 練習用の会社の機器のIPか（127.0.0.21〜40 のうち、実際に使っているもの）
function isPracticeIp(ip) {
  return Object.prototype.hasOwnProperty.call(byIp, String(ip));
}

// まだ起動していなければ起動する（何度呼んでも1回だけ）
let starting = null;
function ensureStarted() {
  if (!starting) starting = startCompany().catch((err) => { starting = null; throw err; });
  return starting;
}

module.exports = { startCompany, ensureStarted, providers, vendorOf, isPracticeName, isPracticeIp, DOMAIN, HOSTS };
