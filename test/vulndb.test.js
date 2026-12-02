'use strict';
// =====================================================================
// vulndb.test.js … バージョンの比べ方と、脆弱性の範囲の当てはめ方のテスト（通信なし）
// =====================================================================

const test = require('node:test');
const assert = require('node:assert/strict');
const { compareVersions, inRange, fixMissingStarts } = require('../src/main/lib/vulndb');
const { pickFixForBranch } = require('../src/main/lib/entrance-scan');
const { normalizeDomain, isPrivateIp } = require('../src/main/lib/discover');

test('バージョンの大小比べ（メーカーごとの書き方）', () => {
  assert.equal(compareVersions('7.0.12', '7.0.13'), -1);
  assert.equal(compareVersions('7.2', '7.2.0'), 0);
  assert.equal(compareVersions('9.18(4)', '9.18(3)'), 1);
  assert.equal(compareVersions('22.7R2.3', '22.7r2.10'), -1);
  assert.equal(compareVersions('13.1-49.15', '13.1-49.13'), 1);
  assert.equal(compareVersions('10.2.0.2-20sv', '10.2.0.5-d-29sv'), -1);
});

test('範囲の当てはめ（以上・未満・以下・特定の版）', () => {
  assert.equal(inRange('7.2.6', { s: '7.2.0', e: '7.2.7', ex: 1 }), true);
  assert.equal(inRange('7.2.7', { s: '7.2.0', e: '7.2.7', ex: 1 }), false, '未満なので 7.2.7 は対象外');
  assert.equal(inRange('6.5.1.11', { s: '6.5.0.0', e: '6.5.1.11' }), true, '以下なので同じ版は対象');
  assert.equal(inRange('22.7r2.3', { v: '22.7r2.3' }), true);
  assert.equal(inRange('22.7r2.4', { v: '22.7r2.3' }), false);
});

test('開始の書いていない範囲を補う（7.3.5 が「8.2.2 未満」に誤って当たらない）', () => {
  const list = [{ cve: 'X', e: '7.3.4-7015', ex: 1 }, { cve: 'X', e: '8.2.2-8015', ex: 1 }];
  fixMissingStarts(list);
  assert.equal(list[0].s, undefined, 'いちばん古い系列はそのまま');
  assert.equal(list[1].s, '8');
  assert.equal(list.some((r) => inRange('7.3.5', r)), false);
  assert.equal(list.some((r) => inRange('8.2.1', r)), true);
});

test('同じ系列の修正版を選ぶ', () => {
  assert.equal(pickFixForBranch('7.2.6', ['7.0.14', '7.2.7', '7.2.12', '7.4.3']), '7.2.12');
  assert.equal(pickFixForBranch('7.6.0', ['7.0.14', '7.2.7']), '');
});

test('ドメインの読み取りと社内用アドレスの判定', () => {
  assert.equal(normalizeDomain('yamada@Example.co.jp'), 'example.co.jp');
  assert.equal(normalizeDomain('https://www.example.co.jp/about'), 'example.co.jp');
  assert.equal(normalizeDomain('あいう'), null);
  assert.equal(isPrivateIp('192.168.1.1'), true);
  assert.equal(isPrivateIp('10.0.0.5'), true);
  assert.equal(isPrivateIp('203.0.113.10'), false);
});

// ---------------------------------------------------------------------
// 打ち間違いのバージョンを「OK」にしない
// ---------------------------------------------------------------------
test('「99」「7」「123456」は OK ではなく「照合できません」、正しい形は照合する', () => {
  const vulndb = require('../src/main/lib/vulndb');
  vulndb.useFile(require('node:path').join(__dirname, 'fixtures', 'vulndb-test.json'));
  const { versionFindings } = require('../src/main/lib/entrance-scan');
  const { findProduct } = require('../src/main/lib/vpn-detect');
  const forti = findProduct('fortinet-fortigate');
  for (const typo of ['99', '7', '7.2', '123456', '99.1.1', '1.0.0']) {
    const f = versionFindings('x', forti, typo, 'input')[0];
    assert.equal(f.level, 'warn', `${typo} が ${f.level} になった`);
    assert.match(f.what, /照合できません/);
  }
  assert.equal(versionFindings('x', forti, '7.2.6', 'input')[0].level, 'danger');
  assert.equal(versionFindings('x', forti, '7.2.7', 'input')[0].level, 'ok');
});
