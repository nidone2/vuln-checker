'use strict';
// =====================================================================
// vulndb.js … 「悪用が確認された脆弱性」のデータベース（手入力は不要）
//
//   作り方（buildVulnDb）
//     ① CISA KEV … 実際に悪用が確認された脆弱性の一覧（CVE番号・名前・追加日）
//     ② NVD      … その脆弱性が「どの製品の、どのバージョンからどのバージョンまで」に
//                   当てはまるかの情報（hasKev＝KEVに載っているものだけをまとめて取得）
//     この2つを合わせて、製品ごとの「危ないバージョンの範囲」の表を作ります。
//
//   使い方（matchVersion）
//     製品（例 fortinet:fortios）とバージョン（例 7.2.6）を渡すと、
//     当てはまる悪用済みの脆弱性の一覧と、「何以上に更新すればよいか」を返します。
//
//   データはアプリに同梱（data/vulndb.json）し、画面の「最新に更新」で取り直せます。
// =====================================================================

const fs = require('node:fs');
const path = require('node:path');
const { getJson } = require('./http-json');

const KEV_URL = 'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json';
const NVD_URL = 'https://services.nvd.nist.gov/rest/json/cves/2.0?hasKev&resultsPerPage=2000';

const BUNDLED = path.join(__dirname, '..', '..', '..', 'data', 'vulndb.json');
let userFile = null; // 更新したデータの保存先（アプリのユーザーデータの場所）
let db = null;

function setUserDataDir(dir) {
  userFile = path.join(dir, 'vulndb.json');
  db = null;
}

// ---------------------------------------------------------------------
// バージョンの比べ方
//   数字だけを左から順に比べる。「7.2.6」→[7,2,6]、「9.18(4)」→[9,18,4]、
//   「22.7R2.3」→[22,7,2,3]、「13.1-49.15」→[13,1,49,15]
// ---------------------------------------------------------------------
function toNumbers(v) {
  return (String(v).match(/\d+/g) || []).map(Number);
}
function compareVersions(a, b) {
  const x = toNumbers(a);
  const y = toNumbers(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const p = x[i] || 0;
    const q = y[i] || 0;
    if (p !== q) return p < q ? -1 : 1;
  }
  return 0;
}
function isValidVersion(v) {
  return typeof v === 'string' && v.length <= 40 && /\d/.test(v) && /^[0-9A-Za-z.()\-_: ]+$/.test(v);
}

// NVD の書き方（「9.1.7\(9\)」のような \ 付き）を普通の文字に戻す
function clean(v) {
  return String(v || '').replace(/\\/g, '');
}

// ---------------------------------------------------------------------
// データを作る（ネットから取得）
// ---------------------------------------------------------------------
async function buildVulnDb(onProgress = () => {}) {
  onProgress('CISA KEV を取得しています（www.cisa.gov）');
  const kev = await getJson(KEV_URL, { timeoutMs: 60000, maxBytes: 30_000_000 });
  onProgress('NVD から該当バージョンの範囲を取得しています（services.nvd.nist.gov）');
  const nvd = await fetchAllNvd();

  // ① KEV の情報（名前・追加日・ランサムウェアでの利用）
  const cves = {};
  for (const v of kev.vulnerabilities || []) {
    cves[v.cveID] = {
      name: v.vulnerabilityName,
      vendor: v.vendorProject,
      product: v.product,
      added: v.dateAdded,
      ransomware: v.knownRansomwareCampaignUse === 'Known',
    };
  }

  // ② NVD の範囲情報を、製品（ベンダー:製品名）ごとに並べる
  const products = {};
  for (const item of nvd) {
    const id = item.cve.id;
    if (!cves[id]) continue;
    const perProduct = {};
    for (const conf of item.cve.configurations || []) {
      for (const node of conf.nodes || []) {
        for (const m of node.cpeMatch || []) {
          if (!m.vulnerable) continue;
          // cpe:2.3:o:fortinet:fortios:7.2.6:*:... の形を分解する
          const parts = m.criteria.split(':');
          const key = `${parts[3]}:${parts[4]}`;
          const version = clean(parts[5]);
          const update = clean(parts[6]);
          const r = { cve: id };
          if (m.versionStartIncluding) r.s = clean(m.versionStartIncluding);
          if (m.versionStartExcluding) { r.s = clean(m.versionStartExcluding); r.sx = 1; }
          if (m.versionEndExcluding) { r.e = clean(m.versionEndExcluding); r.ex = 1; }
          if (m.versionEndIncluding) r.e = clean(m.versionEndIncluding);
          if (!r.s && !r.e) {
            if (version === '-' ) continue;               // バージョンの考え方がない
            if (version === '*') r.all = 1;               // 「全バージョン」（データ上）
            else r.v = update && update !== '*' && update !== '-' ? `${version}${update}` : version; // 特定の1版
          }
          (perProduct[key] = perProduct[key] || []).push(r);
        }
      }
    }
    for (const [key, list] of Object.entries(perProduct)) {
      fixMissingStarts(list);
      (products[key] = products[key] || []).push(...list);
    }
  }

  const data = {
    builtAt: new Date().toISOString(),
    kevCatalogVersion: kev.catalogVersion || '',
    kevCount: Object.keys(cves).length,
    sources: { kev: KEV_URL, nvd: NVD_URL },
    cves,
    products,
  };
  return data;
}

// NVD を全ページ取る（1ページ最大2000件。KEVは約1800件なので普通は1回）
async function fetchAllNvd() {
  const all = [];
  let start = 0;
  for (let page = 0; page < 5; page++) {
    const j = await getJson(`${NVD_URL}&startIndex=${start}`, { timeoutMs: 180000, maxBytes: 120_000_000 });
    all.push(...(j.vulnerabilities || []));
    start += j.resultsPerPage || 2000;
    if (start >= j.totalResults) break;
    await new Promise((r) => setTimeout(r, 6500)); // キー無しの利用は30秒に5回まで
  }
  return all;
}

// ---------------------------------------------------------------------
// 「開始の書いていない範囲」を補う
//   例：SonicOS の同じ脆弱性に「7.3.4 未満」「8.2.2 未満」の2つがあるとき、
//   そのままだと 7.3.5 が「8.2.2 未満」に当たってしまう（誤り）。
//   別の系列の範囲があるときは、終わりの版の系列（8.x）から始まるとみなす。
// ---------------------------------------------------------------------
function fixMissingStarts(list) {
  const ranged = list.filter((r) => r.e);
  for (const r of ranged) {
    if (r.s) continue;
    const major = toNumbers(r.e)[0];
    const lowerExists = ranged.some((o) => o !== r && toNumbers(o.e)[0] < major);
    if (lowerExists) r.s = String(major);
  }
}

// ---------------------------------------------------------------------
// データを読む（更新したものがあればそちら、なければ同梱のもの）
// ---------------------------------------------------------------------
function load() {
  if (db) return db;
  for (const file of [userFile, BUNDLED]) {
    if (!file || !fs.existsSync(file)) continue;
    try {
      db = JSON.parse(fs.readFileSync(file, 'utf8'));
      db.file = file;
      return db;
    } catch {
      /* 壊れていたら次の候補へ */
    }
  }
  db = { builtAt: '', kevCount: 0, cves: {}, products: {} };
  return db;
}

async function update(onProgress) {
  const data = await buildVulnDb(onProgress);
  const target = userFile || BUNDLED;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, JSON.stringify(data));
  db = null;
  return status();
}

function useFile(file) {
  // テスト用：決まったデータを使う
  db = JSON.parse(fs.readFileSync(file, 'utf8'));
  db.file = file;
}

function status() {
  const d = load();
  return { builtAt: d.builtAt, kevCount: d.kevCount, kevCatalogVersion: d.kevCatalogVersion || '', sources: { kev: KEV_URL, nvd: NVD_URL } };
}

// ---------------------------------------------------------------------
// 照合：productKeys（例 ['fortinet:fortios']）と version を渡す
//   戻り値：{ hits: [...], noRange: [...], total }
//     hits    … このバージョンに当てはまる悪用済み脆弱性
//     noRange … この製品の悪用済み脆弱性のうち、範囲の情報がなく照合できないもの
//     total   … この製品の悪用済み脆弱性の数
// ---------------------------------------------------------------------
function inRange(version, r) {
  if (r.v) return compareVersions(version, r.v) === 0;
  if (r.all) return true;
  if (r.s) {
    const c = compareVersions(version, r.s);
    if (c < 0 || (c === 0 && r.sx)) return false;
  }
  if (r.e) {
    const c = compareVersions(version, r.e);
    if (c > 0 || (c === 0 && r.ex)) return false;
  }
  return true;
}

function matchVersion(productKeys, version) {
  const d = load();
  const byCve = new Map();
  const all = new Set();
  for (const key of productKeys) {
    for (const r of d.products[key] || []) {
      all.add(r.cve);
      if (!inRange(version, r)) continue;
      const hit = byCve.get(r.cve) || { cve: r.cve, fixed: [], allVersions: false, exactOnly: true };
      if (r.e && r.ex) hit.fixed.push(r.e);              // 「r.e 未満が対象」＝ r.e で修正
      if (r.e && !r.ex) hit.fixed.push(`${r.e} より新しい版`);
      if (r.all) hit.allVersions = true;
      if (!r.v) hit.exactOnly = false;
      byCve.set(r.cve, hit);
    }
  }
  const hits = [...byCve.values()].map((h) => ({ ...h, ...(d.cves[h.cve] || {}), fixed: [...new Set(h.fixed)] }))
    .sort((a, b) => String(b.added).localeCompare(String(a.added)));
  return { hits, total: all.size };
}

// その製品に悪用済みの脆弱性がいくつあるか（バージョンが分からないときの説明用）
function countForProduct(productKeys) {
  const d = load();
  const set = new Set();
  for (const key of productKeys) for (const r of d.products[key] || []) set.add(r.cve);
  const list = [...set].map((id) => ({ cve: id, ...(d.cves[id] || {}) })).sort((a, b) => String(b.added).localeCompare(String(a.added)));
  return { count: set.size, recent: list.slice(0, 5), ransomware: list.filter((x) => x.ransomware).length };
}

// その製品のデータに出てくる系列（先頭の数字）の範囲。打ち間違いの判定に使う
function knownMajors(productKeys) {
  const d = load();
  let min = Infinity;
  let max = -Infinity;
  for (const key of productKeys) {
    for (const r of d.products[key] || []) {
      for (const x of [r.s, r.e, r.v]) {
        const n = toNumbers(x || '')[0];
        if (n === undefined) continue;
        if (n < min) min = n;
        if (n > max) max = n;
      }
    }
  }
  return min === Infinity ? null : { min, max };
}

function cveInfo(id) {
  return load().cves[id] || null;
}

module.exports = {
  KEV_URL, NVD_URL, setUserDataDir, buildVulnDb, update, useFile, status,
  matchVersion, countForProduct, cveInfo, knownMajors, toNumbers, compareVersions, isValidVersion, inRange, fixMissingStarts,
};
