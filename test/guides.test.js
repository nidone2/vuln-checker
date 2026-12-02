'use strict';
// =====================================================================
// guides.test.js … 初めての人向けの説明（rules/guides.json）の付け忘れを防ぐテスト
// =====================================================================

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadRules } = require('../src/main/lib/signals');
const { portGuide, addItemGuide } = require('../src/main/lib/guides');
const { portFindings } = require('../src/main/lib/entrance-scan');

test('「今すぐ対応」「要確認」になる入口には、すべて専用の説明がある', () => {
  const guides = loadRules('guides.json');
  for (const [port, r] of Object.entries(loadRules('ports.json').ports)) {
    if (r.level === 'info') continue;
    assert.ok(guides.portKinds[guides.portKindOf[port]], `${port}番の説明がない`);
    const g = portGuide(port, '203.0.113.10');
    assert.ok(g.state && g.normalLabel && g.normal && g.steps.length >= 3, `${port}番の説明が足りない`);
    assert.doesNotMatch(JSON.stringify(g), /\{(port|ip|hint)\}|@close/, `${port}番に置き換え忘れがある`);
  }
});

test('ファイル共有は「見放題と決まったわけではない」、用途の分からない入口は目安を伝える', () => {
  const { list } = portFindings('nas.example.test', { ports: [445, 5000, 110], tags: [] }, '203.0.113.10');
  const of = (port) => list.find((f) => f.title.includes(`（${port}番）`));
  assert.match(of(445).state, /見放題.*決まったわけではなく/);
  assert.match(of(5000).state, /NAS/);
  assert.match(of(5000).ask, /5000 番/, '業者に送る依頼文に番号を入れる');
  assert.ok(of(5000).steps.some((s) => s.includes('203.0.113.10')), '機器の住所を手順に入れる');
  assert.match(of(110).steps[0], /いきなり閉じないで/);
});

test('OK の項目と「確認できませんでした」の項目には、問題があるような説明を付けない', () => {
  const base = { title: '古い暗号方式（TLS 1.0）' };
  assert.equal(addItemGuide({ ...base, level: 'ok', what: '断られました。' }).state, undefined);
  assert.equal(addItemGuide({ ...base, level: 'warn', what: '受け付けるか確認できませんでした。' }).state, undefined);
  assert.ok(addItemGuide({ ...base, level: 'warn', what: '受け付けています。' }).state);
});
