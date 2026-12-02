'use strict';
// =====================================================================
// vpn-detect.js … ログイン画面の特徴から、VPN製品の種類を判別する
//   ルールは rules/vpn-fingerprints.json に書かれています。
//   判別はあくまで「目安」です（OK / 要対応 の判定には使いません）。
// =====================================================================

const { loadRules, pageContext, matchAll, matchSignal } = require('./signals');

function detectVpn(page) {
  const rules = loadRules('vpn-fingerprints.json');
  const ctx = pageContext(page);

  // 製品ごとに、当たった特徴の重みを合計する
  const candidates = rules.products.map((p) => {
    const hits = matchAll(ctx, p.signals);
    const score = hits.reduce((sum, h) => sum + (Number(h.weight) || 1), 0);
    return { product: p, hits, score };
  }).filter((c) => c.score > 0).sort((a, b) => b.score - a.score);

  const best = candidates.find((c) => c.score >= (c.product.threshold || 3)) || null;

  // バージョン：判別できた製品のルールで探す（外から見えることは少ない）
  let version = '';
  let versionEvidence = '';
  if (best) {
    for (const vs of best.product.versionSignals || []) {
      const found = matchSignal(ctx, vs);
      if (found && /\d/.test(found)) {
        version = found;
        versionEvidence = `${vs.where} から「${found}」を読み取り`;
        break;
      }
    }
  }

  // 管理画面らしさ：判別した製品のルール ＋ 製品に関係ない共通ルール
  const adminRules = [...(best ? best.product.adminSignals || [] : []), ...(rules.genericAdminSignals || [])];
  const adminHits = matchAll(ctx, adminRules);

  return {
    product: best ? summary(best.product) : null,
    evidence: best ? best.hits.map((h) => `${h.label}（${h.found}）`) : [],
    // 判別まではいかなかったが、いくつか特徴が当たった製品
    others: candidates.filter((c) => c !== best).map((c) => ({ name: c.product.name, score: c.score })),
    version,
    versionEvidence,
    adminHits: adminHits.map((h) => `${h.label}（${h.found}）`),
  };
}

// 画面に渡す製品情報（質問コーナーで使う案内を含む）
function summary(p) {
  return {
    id: p.id,
    name: p.name,
    versionGuide: p.versionGuide || [],
    versionExample: p.versionExample || '',
    psirtUrl: p.psirtUrl || '',
    cpe: p.cpe || [],
    versionMinParts: p.versionMinParts || 2,
  };
}

// 製品一覧（判別できなかったとき、画面で自分で選んでもらうため）
function listProducts() {
  return loadRules('vpn-fingerprints.json').products.map(summary);
}

function findProduct(id) {
  return loadRules('vpn-fingerprints.json').products.find((p) => p.id === id) || null;
}

// ---------------------------------------------------------------------
// InternetDB の cpe（例 cpe:/o:fortinet:fortios:7.2.4）から製品とバージョンを読む
//   戻り値：[{ key: 'fortinet:fortios', version: '7.2.4' または '', product: 製品ルール or null }]
// ---------------------------------------------------------------------
function parseCpes(cpes) {
  const products = loadRules('vpn-fingerprints.json').products;
  return (cpes || []).map((c) => {
    const p = String(c).replace(/^cpe:\/?/, '').replace(/^2\.3:/, '').split(':');
    // p = [種類, ベンダー, 製品, バージョン…]
    const key = `${p[1]}:${p[2]}`;
    const version = p[3] && p[3] !== '*' && p[3] !== '-' ? p[3] : '';
    const product = products.find((x) => (x.cpe || []).includes(key)) || null;
    return { key, version, product: product ? summary(product) : null, raw: c };
  }).filter((x) => x.key && !x.key.includes('undefined'));
}

module.exports = { detectVpn, listProducts, findProduct, parseCpes };
