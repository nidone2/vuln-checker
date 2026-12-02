'use strict';
// =====================================================================
// backtest.test.js … VPN 機器の「見逃し」と「誤って赤」を、同梱データで確かめる
//
//   data/vulndb.json に載っている「実際に悪用された脆弱性」の範囲ごとに、
//   ・範囲の中のバージョンを入れたら、必ず「今すぐ対応」になるか（見逃しがないか）
//   ・修正版のバージョンを入れたら、その脆弱性に当てはまらないか（誤って赤が出ないか）
//   ・よく知られた事件の脆弱性が、照合の対象に入っているか
//   を、VPN 製品ごとに全部試します。通信はしません。
// =====================================================================

const test = require('node:test');
const assert = require('node:assert/strict');
const vulndb = require('../src/main/lib/vulndb');
const { versionFindings } = require('../src/main/lib/entrance-scan');
const { listProducts, findProduct } = require('../src/main/lib/vpn-detect');
const data = require('../data/vulndb.json');

const products = listProducts().map((p) => findProduct(p.id));

// その製品で、このバージョンのときに照合する cpe（別の機種とは照合しない）
const cpesFor = (p, version) => (p.cpe || []).filter((key) => vulndb.toNumbers(version)[0] >= ((p.cpeMinMajor || {})[key] || 0));

// 範囲の中にあるバージョンを1つ作る（画面での入力と同じく、数字の数をそろえる）
function insideVersion(p, r) {
  let v = null;
  if (r.v) v = r.v;
  else if (r.all) return null;
  else if (r.s && !r.sx) v = r.s;
  else if (r.e && !r.ex) v = r.e;
  else if (r.e) {
    const n = vulndb.toNumbers(r.e);
    const i = n.findLastIndex((x) => x > 0);
    if (i < 0) return null;
    n[i] -= 1;
    for (let j = i + 1; j < n.length; j++) n[j] = 99;
    v = n.join('.');
  }
  if (!v) return null;
  const n = vulndb.toNumbers(v);
  if (n.length < (p.versionMinParts || 2)) {
    while (n.length < (p.versionMinParts || 2)) n.push(0);
    v = n.join('.');
  }
  return vulndb.inRange(v, r) ? v : null;
}

test('VPN 製品ごとに、悪用済みの脆弱性に当てはまるバージョンは必ず「今すぐ対応」になる（見逃しがない）', () => {
  const misses = [];
  let tried = 0;
  for (const p of products) {
    for (const key of p.cpe || []) {
      for (const r of data.products[key] || []) {
        const v = insideVersion(p, r);
        if (!v || !cpesFor(p, v).includes(key)) continue;
        tried++;
        const f = versionFindings('backtest', p, v, 'input')[0];
        if (f.level !== 'danger') misses.push(`${p.name}：${r.cve}（${v}）→ ${f.level}`);
      }
    }
  }
  assert.ok(tried > 1000, `試した数が少なすぎる（${tried}件）`);
  assert.deepEqual(misses, [], `見逃し：\n${misses.join('\n')}`);
});

test('修正版のバージョンを入れたら、その脆弱性には当てはまらない（誤って赤が出ない）', () => {
  const wrong = [];
  for (const p of products) {
    for (const key of p.cpe || []) {
      for (const r of data.products[key] || []) {
        if (!(r.e && r.ex)) continue; // 「r.e 未満が対象」＝ r.e で修正済み
        const n = vulndb.toNumbers(r.e);
        while (n.length < (p.versionMinParts || 2)) n.push(0);
        const fixed = vulndb.toNumbers(r.e).length < n.length ? n.join('.') : r.e;
        const cpes = cpesFor(p, fixed);
        if (!cpes.includes(key)) continue;
        const hit = vulndb.matchVersion([key], fixed).hits.find((h) => h.cve === r.cve);
        // 同じ脆弱性の別の範囲（ほかの系列）に入っているときは、それは正しい当てはまり
        const otherRange = (data.products[key] || []).some((o) => o !== r && o.cve === r.cve && vulndb.inRange(fixed, o));
        if (hit && !otherRange) wrong.push(`${p.name}：${r.cve} は ${fixed} で修正済みなのに当てはまる`);
      }
    }
  }
  assert.deepEqual(wrong, [], wrong.join('\n'));
});

test('よく知られた VPN の事件の脆弱性は、どれも照合の対象に入っている', () => {
  const famous = {
    'fortinet-fortigate': ['CVE-2018-13379', 'CVE-2022-42475', 'CVE-2023-27997', 'CVE-2024-21762'],
    'ivanti-connect-secure': ['CVE-2019-11510', 'CVE-2023-46805', 'CVE-2024-21887', 'CVE-2025-0282'],
    'sonicwall-sma': ['CVE-2021-20016', 'CVE-2021-20038', 'CVE-2025-23006'],
    'sonicwall-sonicos': ['CVE-2024-40766'],
    'paloalto-globalprotect': ['CVE-2024-3400'],
    'cisco-asa': ['CVE-2020-3452', 'CVE-2023-20269'],
    'citrix-netscaler': ['CVE-2019-19781', 'CVE-2023-3519', 'CVE-2023-4966'],
    'checkpoint-gateway': ['CVE-2024-24919'],
    'f5-bigip-apm': ['CVE-2020-5902', 'CVE-2022-1388', 'CVE-2023-46747'],
    'array-ag': ['CVE-2023-28461'],
    'zyxel-firewall': ['CVE-2022-30525', 'CVE-2023-28771', 'CVE-2024-11667'],
    'watchguard-firebox': ['CVE-2022-23176', 'CVE-2022-26318'],
    'sophos-firewall': ['CVE-2020-12271', 'CVE-2022-1040', 'CVE-2022-3236'],
    'juniper-srx': ['CVE-2023-36845', 'CVE-2023-36846'],
  };
  const missing = [];
  for (const [id, cves] of Object.entries(famous)) {
    const p = findProduct(id);
    assert.ok(p, `${id} が製品の一覧にない`);
    const have = new Set((p.cpe || []).flatMap((key) => (data.products[key] || []).map((r) => r.cve)));
    for (const cve of cves) if (!have.has(cve)) missing.push(`${p.name}：${cve}`);
  }
  assert.deepEqual(missing, [], `照合の対象にない：\n${missing.join('\n')}`);
});

test('SonicWall SMA 1000 の 12.4.3-02800 は、悪用済みの CVE-2025-23006 で「今すぐ対応」（以前は見逃していた）', () => {
  const f = versionFindings('backtest', findProduct('sonicwall-sma'), '12.4.3-02800', 'input')[0];
  assert.equal(f.level, 'danger');
  assert.match(f.ask, /CVE-2025-23006/);
  // 同じ名前の SMA 100（10 系）は、SMA 1000 の脆弱性と照合しない
  const sma100 = versionFindings('backtest', findProduct('sonicwall-sma'), '10.2.1.14-75sv', 'input')[0];
  assert.doesNotMatch(JSON.stringify(sma100), /CVE-2025-23006/);
});

test('追加した VPN 製品を、ログイン画面の特徴から見分ける（ほかの製品と取り違えない）', () => {
  const { detectVpn } = require('../src/main/lib/vpn-detect');
  const page = (url, body = '', setCookies = []) => ({ visits: [{ url, status: 200 }], body, setCookies, headers: {} });
  const cases = [
    ['checkpoint-gateway', page('https://vpn.example.co.jp/sslvpn/Login/Login', '<title>Check Point Mobile</title>')],
    ['f5-bigip-apm', page('https://vpn.example.co.jp/my.policy', '', ['MRHSession=abc; path=/'])],
    ['zyxel-firewall', page('https://vpn.example.co.jp/', '<form action="/weblogin.cgi" method="post">Zyxel')],
    ['watchguard-firebox', page('https://vpn.example.co.jp/sslvpn_logon.shtml', 'WatchGuard')],
    ['sophos-firewall', page('https://vpn.example.co.jp/userportal/webpages/myaccount/login.jsp', 'Sophos')],
    ['juniper-srx', page('https://fw.example.co.jp/', '<script src="/webauth_operation.php"></script>J-Web')],
  ];
  for (const [id, p] of cases) assert.equal((detectVpn(p).product || {}).id, id, id);
  // 管理画面の特徴は「管理画面がつながる」として知らせる
  assert.ok(detectVpn(page('https://fw.example.co.jp/tmui/login.jsp')).adminHits.length, 'BIG-IP の設定画面');
  assert.ok(detectVpn(page('https://fw.example.co.jp/webconsole/webpages/login.jsp')).adminHits.length, 'Sophos の管理画面');
  // WatchGuard の sslvpn_logon.shtml を Check Point（/sslvpn）と取り違えない
  assert.notEqual((detectVpn(page('https://vpn.example.co.jp/sslvpn_logon.shtml', '')).product || {}).id, 'checkpoint-gateway');
  // 「Check Point」の文字だけのページ（ニュース記事など）は Check Point と決めない
  assert.equal(detectVpn(page('https://www.example.co.jp/news', 'Check Point の製品を導入しました')).product, null);
  // 特徴を確かめられていない Array は、自動では判別しない
  assert.equal(detectVpn(page('https://vpn.example.co.jp/', 'Array Networks')).product, null);
});
