'use strict';
// =====================================================================
// net-probe.js … 診断対象と実際に通信する処理を「ここだけ」に集めたファイル
//
//   - getTlsInfo   … TLS接続（暗号化通信のあいさつ）をして、証明書の中身を見る
//   - tryOldTls    … 古いTLS（1.0 / 1.1）で接続できるかを1回だけ試す
//   - fetchPage    … ログイン画面をGETで1ページ見る（転送は同じホストだけ追う）
//
// どれも、名前解決で確認したIPアドレスにだけ接続します（pinnedLookup）。
// 途中で名前解決の結果がすり替わっても、確認していない相手には繋がりません。
// ログイン操作・パスワード送信・パスの総当たりは一切しません。
// =====================================================================

const tls = require('node:tls');     // Node標準：暗号化通信
const https = require('node:https'); // Node標準：https のページ取得
const http = require('node:http');   // Node標準：http のページ取得
const net = require('node:net');
const fs = require('node:fs');
const { LIMITS } = require('./limits');

// ---------------------------------------------------------------------
// テスト用の認証局（ダミーサーバ・練習用の会社の証明書を発行した役）を信頼するかどうか
//   onlyFor を渡すと、そのIPに繋ぐときだけ信頼する（普通は練習用の会社 127.0.0.21〜40 だけ）。
//   本物の会社のサイトに繋ぐときは、世界で信頼されている認証局だけを使う。
// ---------------------------------------------------------------------
let extraCa = null;
let extraCaFor = null;
function useTestCa(pemPath, onlyFor = null) {
  extraCa = fs.readFileSync(pemPath, 'utf8');
  extraCaFor = onlyFor;
}
function trustedCas(ip) {
  if (!extraCa || (extraCaFor && !extraCaFor(ip))) return undefined; // undefined＝標準のまま
  // tls.rootCertificates … Nodeに入っている、世界で信頼されている認証局の一覧
  return [...tls.rootCertificates, extraCa];
}
function isUsingTestCa() {
  return extraCa !== null;
}

// ---------------------------------------------------------------------
// pinnedLookup … 「このIPにだけ繋ぐ」ための名前解決の差し替え
//   Node は接続のたびに名前解決するので、それを確認済みIPに固定する
// ---------------------------------------------------------------------
function pinnedLookup(ip) {
  const family = net.isIP(ip);
  return (hostname, options, callback) => {
    if (options && options.all) callback(null, [{ address: ip, family }]);
    else callback(null, ip, family);
  };
}

// 接続先の共通設定を作る
function baseOptions(target, ip) {
  const opts = {
    host: target.host,
    port: target.port,
    lookup: pinnedLookup(ip),
    // 証明書に問題があっても接続自体は続ける（問題点を「結果」として表示するため）。
    // ここで止めると、期限切れ証明書のサイトを「確認できず」としか言えなくなる。
    rejectUnauthorized: false,
    ca: trustedCas(ip),
  };
  // SNI（接続先ホスト名を相手に伝える仕組み）。IPアドレス直打ちのときは付けない
  if (!net.isIP(target.host)) opts.servername = target.host;
  return opts;
}

// TLS接続を1本つくる（つながったら socket を返す）
function connectTls(target, ip, extra = {}) {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({ ...baseOptions(target, ip), ...extra }, () => resolve(socket));
    socket.setTimeout(LIMITS.TIMEOUT_MS, () => {
      const err = new Error('応答がありませんでした（時間切れ）');
      err.code = 'ETIMEDOUT';
      socket.destroy(err);
    });
    socket.once('error', reject);
  });
}

// 証明書の「名前」部分（{ CN: 'vpn.example', O: '会社' }）を読みやすい文字にする
function nameToText(name) {
  if (!name) return '';
  return ['CN', 'O', 'OU', 'C'].filter((k) => name[k]).map((k) => `${k}=${name[k]}`).join(', ');
}

// ---------------------------------------------------------------------
// getTlsInfo … 証明書と、使われたTLSバージョンを調べる（TLS接続 1回）
// ---------------------------------------------------------------------
async function getTlsInfo(target, ip, budget) {
  return budget.run('tls', `TLS接続 ${target.host}:${target.port}（${ip}）で証明書を確認`, async () => {
    const socket = await connectTls(target, ip);
    try {
      const cert = socket.getPeerCertificate(true); // true＝発行元の証明書もたどれる形で
      if (!cert || !cert.valid_to) throw new Error('証明書を受け取れませんでした');
      // 自己署名（自分で自分を証明している）かどうか：発行元が自分自身
      const issuerCert = cert.issuerCertificate;
      const selfSigned = !issuerCert || issuerCert.fingerprint256 === cert.fingerprint256;
      // ホスト名と証明書の一致を、Node標準の判定で確かめる（問題なければ undefined）
      const identityError = tls.checkServerIdentity(target.host, cert);
      return {
        protocol: socket.getProtocol(),               // 例：TLSv1.3
        cipher: (socket.getCipher() || {}).name || '', // 暗号の種類
        authorized: socket.authorized,                 // 信頼された発行元で、期限内か
        authorizationError: socket.authorizationError ? String(socket.authorizationError) : '',
        subject: nameToText(cert.subject),
        issuer: nameToText(cert.issuer),
        san: cert.subjectaltname || '',                // 証明書に書かれた対象ホスト名の一覧
        validFrom: new Date(cert.valid_from).toISOString(),
        validTo: new Date(cert.valid_to).toISOString(),
        selfSigned,
        hostnameError: identityError ? identityError.message : '',
      };
    } finally {
      socket.destroy();
    }
  });
}

// 暗号の部品の違いへの対応
//   Node（OpenSSL）… 古いTLSを試すには ciphers に SECLEVEL=0 の指定が必要
//   アプリ（Electron＝BoringSSL）… その指定はエラーになり、指定なしで古いTLSを試せる
const IS_BORINGSSL = !/^[1-9]/.test(String(process.versions.openssl || ''));
const OLD_TLS_OPTIONS = IS_BORINGSSL ? {} : { ciphers: 'DEFAULT@SECLEVEL=0' };

// ---------------------------------------------------------------------
// tryOldTls … 古いTLS（'TLSv1' か 'TLSv1.1'）だけを使って接続を試す（TLS接続 1回）
//   結果：'accepted'（受け付けた）/ 'rejected'（断られた）/ 'unknown'（判断できない）
// ---------------------------------------------------------------------
async function tryOldTls(target, ip, version, budget) {
  try {
    return await budget.run('tls', `TLS接続 ${target.host}:${target.port} を ${version} だけで試す`, async () => {
      let socket;
      try {
        socket = await connectTls(target, ip, {
          minVersion: version,
          maxVersion: version,
          // 古いTLSは手元でも普段は無効なので、この確認のときだけ許す（上の OLD_TLS_OPTIONS）
          ...OLD_TLS_OPTIONS,
        });
        return { result: 'accepted', detail: `${socket.getProtocol()} で接続できました` };
      } catch (err) {
        const code = String(err.code || '');
        const msg = String(err.message || '');
        // 相手から「そのバージョンは使えない」と返された・切られた ＝ 断られた
        if (/ALERT|WRONG_VERSION|UNSUPPORTED_PROTOCOL|ECONNRESET/.test(code) || /alert|socket hang up|wrong version/i.test(msg)) {
          return { result: 'rejected', detail: '接続を断られました' };
        }
        return { result: 'unknown', detail: `判断できませんでした（${code || msg}）` };
      } finally {
        if (socket) socket.destroy();
      }
    });
  } catch (err) {
    return { result: 'unknown', detail: err.message };
  }
}

// ---------------------------------------------------------------------
// httpGet … 1ページだけGETする（ページを見るだけ。送るデータは無し）
// ---------------------------------------------------------------------
function httpGet(urlText, target, ip) {
  const u = new URL(urlText);
  const isHttps = u.protocol === 'https:';
  const mod = isHttps ? https : http;
  return new Promise((resolve, reject) => {
    const opts = {
      ...baseOptions(target, ip),
      port: Number(u.port) || (isHttps ? 443 : 80),
      method: 'GET',
      path: u.pathname + u.search,
      agent: false, // 接続を使い回さない（1回ずつ数えるため）
      headers: {
        'User-Agent': LIMITS.USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
        'Accept-Language': 'ja,en;q=0.8',
      },
    };
    const req = mod.request(opts, (res) => {
      const chunks = [];
      let size = 0;
      let truncated = false;
      res.on('data', (chunk) => {
        size += chunk.length;
        if (size <= LIMITS.MAX_BODY_BYTES) chunks.push(chunk);
        else if (!truncated) {
          truncated = true;
          res.destroy(); // 大きすぎるページはここで読むのをやめる
        }
      });
      res.on('close', () => {
        resolve({
          url: urlText,
          status: res.statusCode,
          headers: res.headers, // 名前はすべて小文字になっている
          body: Buffer.concat(chunks).toString('utf8'),
          truncated,
        });
      });
      res.on('error', () => {}); // destroy した時のエラーは無視（close で返す）
    });
    req.setTimeout(LIMITS.TIMEOUT_MS, () => {
      const err = new Error('応答がありませんでした（時間切れ）');
      err.code = 'ETIMEDOUT';
      req.destroy(err);
    });
    req.on('error', reject);
    req.end(); // 本文は送らない
  });
}

// 転送先が「同じホスト」かどうか（別ホストは自社確認していないので追わない）
function sameHost(next, target) {
  if (next.hostname.replace(/^\[|\]$/g, '').toLowerCase() !== target.host) return false;
  const port = Number(next.port) || (next.protocol === 'https:' ? 443 : 80);
  // 同じポート、または http→https の標準的な切り替え（80/443）は同じ相手とみなす
  return port === target.port || port === 443 || port === 80;
}

// ---------------------------------------------------------------------
// fetchPage … ログイン画面を見る。転送（リダイレクト）は同じホストに限り追う
//   戻り値：最後に見たページ ＋ たどったURLの一覧 ＋ 追わなかった転送の記録
// ---------------------------------------------------------------------
async function fetchPage(target, ip, budget, maxGets = 3) {
  let url = target.url;
  const visits = [];
  const setCookies = [];
  let notFollowed = '';
  for (;;) {
    const res = await budget.run('http', `GET ${url}（${ip}）`, () => httpGet(url, target, ip));
    visits.push({ url, status: res.status });
    const sc = res.headers['set-cookie'];
    if (sc) setCookies.push(...sc);

    const isRedirect = [301, 302, 303, 307, 308].includes(res.status) && res.headers.location;
    if (!isRedirect) return { ...res, visits, setCookies, notFollowed };

    const next = new URL(res.headers.location, url);
    if (!sameHost(next, target)) {
      notFollowed = `別のホスト（${next.host}）への転送は、自社確認をしていないため追いませんでした`;
      return { ...res, visits, setCookies, notFollowed };
    }
    if (budget.remaining('http') <= 0 || visits.length >= maxGets) {
      notFollowed = 'GETの回数上限に達したため、これ以上の転送は追いませんでした';
      return { ...res, visits, setCookies, notFollowed };
    }
    url = next.href;
  }
}

module.exports = { getTlsInfo, tryOldTls, fetchPage, useTestCa, isUsingTestCa };
