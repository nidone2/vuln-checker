'use strict';
// =====================================================================
// practice.test.js … 演習用の会社「テスト商事」で、正解表（practice/正解表.md）の
//   とおりに問題が見つかるかを自動で確かめる（すべてこのPCの中。外には通信しない）
// =====================================================================

const test = require('node:test');
const assert = require('node:assert/strict');
const { api } = require('../src/main/api');
const world = require('../practice/world');

let company;
let result;
let discovery;
test.before(async () => {
  company = await world.ensureStarted(); // アプリは探したときに自動で起動する。終わったら閉じるために先に受け取る
  discovery = await api.discover({ domains: ['info@tesuto-shoji.test'], adminUrls: ['https://shop.tesuto-shoji.test/admin/'], shops: ['https://shop.tesuto-shoji.test/login'] }, () => {});
  const names = discovery.hosts.filter((h) => h.ip && !h.hidden && !h.otherService).map((h) => h.name);
  result = await api.checkEntrances({ discoveryId: discovery.id, names, confirmed: true }, () => {});
});
test.after(() => company.close());

const host = (name) => result.results.find((r) => r.name === `${name}.tesuto-shoji.test`);
const level = (name, title) => {
  const f = host(name).findings.find((x) => x.title.startsWith(title));
  assert.ok(f, `${name}：「${title}」が見つからない`);
  return f.level;
};

test('正解表 A：自動の診断で見つかる', () => {
  assert.equal(level('remote', 'リモートデスクトップ'), 'danger');
  assert.equal(level('nas', 'Windows ファイル共有（SMB）'), 'danger');
  assert.equal(level('nas', '用途の分からない入口'), 'warn');
  assert.equal(level('db', 'データベース（MySQL）'), 'danger');
  assert.equal(level('router', 'Telnet'), 'danger');
  assert.equal(level('router', '機器の管理画面'), 'danger');
  assert.equal(level('vpn', '機器の管理画面'), 'danger');
  assert.equal(level('vpn', 'Fortinet FortiGate（SSL-VPN） のバージョン'), 'warn');
  assert.equal(level('hoshu', 'SonicWall SMA（リモートアクセス装置） の脆弱性'), 'danger');
  const sma = host('hoshu').findings.find((f) => f.title.includes('SonicWall SMA') && f.title.endsWith('の脆弱性'));
  assert.doesNotMatch(JSON.stringify(sma), /CVE-2022-0847|12\.4\.2/, '別の機種（SMA 1000）の脆弱性と照合しない');
  assert.equal(level('hoshu', '古い暗号方式（TLS 1.0）'), 'warn');
  assert.equal(level('mail', 'exim 4.87 の脆弱性'), 'danger');
  assert.equal(level('stg', '検証用・古い機器の可能性'), 'warn');
  assert.equal(level('stg', '証明書の有効期限'), 'warn');
  assert.equal(level('api-v1', '検証用・古い機器の可能性'), 'warn');
  assert.equal(level('shop', '管理画面（shop.tesuto-shoji.test/admin/）'), 'danger');
  assert.equal(discovery.hosts.find((h) => h.name === 'old-shop.tesuto-shoji.test').ip, '');
});

test('正解表 A：よくできている入口は、今すぐ対応なし', () => {
  for (const n of ['app', 'api']) assert.ok(!host(n).findings.some((f) => f.level === 'danger'), n);
});

test('正解表 A-8：質問コーナーで VPN のバージョン 7.2.6 を入れると今すぐ対応', async () => {
  const r = await api.checkVersion({ productId: 'fortinet-fortigate', version: '7.2.6', where: 'vpn.tesuto-shoji.test' });
  assert.equal(r.findings[0].level, 'danger');
});

test('正解表 B：委託先（news）は他社のサービスを指しているので一覧に出さず、診断もできない', async () => {
  const news = discovery.hosts.find((h) => h.name === 'news.tesuto-shoji.test');
  assert.equal(news.hidden, true);
  assert.match(news.otherService, /haishin-pro/);
  assert.ok(discovery.notes.some((n) => n.includes('一覧から外しました')));
  assert.equal(host('news'), undefined);
  await assert.rejects(api.checkEntrances({ discoveryId: discovery.id, names: [news.name], confirmed: true }, () => {}), /選んでください/);
  assert.ok(host('www'), 'CDN を使っている自社のホームページは診断する');
});

test('正解表 C：ネットショップのログイン画面', () => {
  assert.equal(level('shop', 'CAPTCHA'), 'warn');
  assert.equal(level('shop', 'WAF・CDN'), 'warn');
  assert.equal(level('shop', 'CSP'), 'warn');
  assert.equal(level('shop', 'ソフトの種類・バージョンの表示'), 'warn');
  assert.ok(host('shop').communications.length <= 10, '管理画面・ログイン画面・証明書を合わせて10回まで');
});

test('テスト商事として扱うのは tesuto-shoji.test とその機器だけ（本物のアドレスと取り違えない）', () => {
  assert.equal(world.isPracticeName('shop.tesuto-shoji.test'), true);
  assert.equal(world.isPracticeName('tesuto-shoji.test.example.co.jp'), false);
  assert.equal(world.isPracticeName('mytesuto-shoji.test'), false);
  assert.equal(world.isPracticeIp('127.0.0.21'), true);
  assert.equal(world.isPracticeIp('127.0.0.1'), false);
  assert.equal(world.isPracticeIp('203.0.113.10'), false);
});

test('VPN 欄に入れたのに製品を見分けられなかったときは、自分で調べる手順と依頼文を出す', async () => {
  const { checkHost } = require('../src/main/lib/entrance-scan');
  const www = discovery.hosts.find((h) => h.name === 'www.tesuto-shoji.test');
  // ホームページの機器を「VPN 欄に入れた機器」として診断する（VPN の特徴はないので、製品は見分けられない）
  const r = await checkHost({ ...www, vpnInput: true }, () => {});
  const f = r.findings.find((x) => x.title === 'VPN 機器の製品を見分けられませんでした');
  assert.ok(f, '見分けられなかったことを知らせる');
  assert.equal(f.level, 'warn');
  assert.match(f.todo, /メーカーと製品名の調べ方/);
  assert.match(f.ask, /メーカー・型番・ファームウェアのバージョン/);
  // 見分けられた VPN には出さない
  assert.ok(!host('vpn').findings.some((x) => x.title === 'VPN 機器の製品を見分けられませんでした'));
});
