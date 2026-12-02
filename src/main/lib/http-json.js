'use strict';
// =====================================================================
// http-json.js … 公開サービスからデータ（JSON）を取ってくる共通部品
//
//   使う相手は決まっています（どこに何を聞くかは画面にも表示します）
//     - CISA KEV   … 悪用が確認された脆弱性の一覧（送るもの：なし）
//     - NVD        … 脆弱性ごとの「該当バージョンの範囲」（送るもの：なし）
//     - crt.sh / Cert Spotter … 証明書の公開記録（送るもの：会社のドメイン名）
//     - Shodan InternetDB     … そのIPで外から見えている入口（送るもの：IPアドレス）
//   診断結果・回答・ログは、どこにも送りません。
// =====================================================================

const https = require('node:https');

const USER_AGENT = 'vuln-checker/2.0 (free self-check tool)';

// url から JSON を取る。timeoutMs まで待ち、maxBytes を超えたら打ち切る
function getJson(url, { timeoutMs = 30000, maxBytes = 5_000_000, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...headers } }, (res) => {
      if (res.statusCode === 404) {
        res.resume();
        resolve(null); // 「データなし」
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(Object.assign(new Error(`HTTP ${res.statusCode}`), { status: res.statusCode }));
        return;
      }
      const chunks = [];
      let size = 0;
      res.on('data', (c) => {
        size += c.length;
        if (size > maxBytes) {
          req.destroy(new Error('データが大きすぎます'));
          return;
        }
        chunks.push(c);
      });
      res.on('end', () => {
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch {
          reject(new Error('データを読み取れませんでした'));
        }
      });
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('時間切れ')));
    req.on('error', reject);
  });
}

// 失敗したら、少し待ってもう一度だけ試す（crt.sh はよく混み合うため）
async function getJsonRetry(url, options, retries = 1) {
  try {
    return await getJson(url, options);
  } catch (err) {
    if (retries <= 0) throw err;
    await new Promise((r) => setTimeout(r, 2000));
    return getJsonRetry(url, options, retries - 1);
  }
}

module.exports = { getJson, getJsonRetry, USER_AGENT };
