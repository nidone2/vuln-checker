'use strict';
// =====================================================================
// entrance.test.js … 弱点チェック・ネットショップ確認の自動テスト
//   作り物の会社「example.test」と、自分のPCの中のダミーサーバ（127.0.0.11〜17）を使います。
//   本物の公開サービス・本物のサイトには一切通信しません。
//   実行：npm test
// =====================================================================

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { startDummies } = require('../dummy/dummy-servers');
const { api, enableTestMode } = require('../src/main/api');
const vulndb = require('../src/main/lib/vulndb');

const ROOT = path.join(__dirname, '..');
let dummies = [];

test.before(async () => {
  enableTestMode(ROOT, { noDummy: true });
  vulndb.useFile(path.join(__dirname, 'fixtures', 'vulndb-test.json')); // 結果が日によって変わらないように
  dummies = await startDummies(); // すでに動いていれば、それを使う
});
test.after(() => { for (const d of dummies) d.server.close(); });

const noop = () => {};
const find = (result, title) => result.findings.find((f) => f.title.startsWith(title));

test('会社の機器を探す：証明書の記録から名前を見つけ、危ない入口のある機器を先頭に並べる', async () => {
  const d = await api.discover({ domains: ['yamada@example.test'] }, noop);
  assert.deepEqual(d.domains, ['example.test']);
  const names = d.hosts.map((h) => h.name);
  assert.ok(names.includes('vpn.example.test') && names.includes('old-vpn.example.test'));
  assert.deepEqual(names.slice(0, 2).sort(), ['old-vpn.example.test', 'vpn.example.test'], '危ない入口（RDP・SMB）のある機器が先頭');
  assert.equal(d.hosts.find((h) => h.name === 'dev.example.test').ip, '', '名前解決できない名前はIPなし');
  assert.ok(!d.hosts.find((h) => h.name === 'www.example.test').hidden, 'CDN を使っているだけの自社サイトは一覧から外さない');
  assert.ok(d.queries.some((q) => q.service === 'Shodan InternetDB'), '問い合わせ先を記録');
});

test('自社確認がないと診断できない・見つけていない入口は診断できない', async () => {
  const d = await api.discover({ domains: ['example.test'] }, noop);
  await assert.rejects(api.checkEntrances({ discoveryId: d.id, names: ['vpn.example.test'], confirmed: false }, noop), /自社のもの/);
  await assert.rejects(api.checkEntrances({ discoveryId: d.id, names: ['www.google.com'], confirmed: true }, noop), /1つ以上選んで/);
  await assert.rejects(api.checkEntrances({ discoveryId: 'xxx', names: ['vpn.example.test'], confirmed: true }, noop), /やり直して/);
});

test('弱点チェック：RDP・SMB・管理画面・古い版を「今すぐ対応」、設定の良いところを「OK」にする', async () => {
  const d = await api.discover({ domains: ['example.test'] }, noop);
  const r = await api.checkEntrances({ discoveryId: d.id, names: ['vpn.example.test', 'vpn2.example.test', 'old-vpn.example.test', 'mail.example.test'], confirmed: true }, noop);
  const by = Object.fromEntries(r.results.map((x) => [x.name, x]));

  // vpn：RDP が見えている（今すぐ対応）、Fortinet と判別、バージョンは分からない（要確認）
  const vpn = by['vpn.example.test'];
  assert.equal(find(vpn, 'リモートデスクトップ').level, 'danger');
  assert.equal(vpn.products[0].id, 'fortinet-fortigate');
  assert.equal(find(vpn, 'Fortinet FortiGate（SSL-VPN） のバージョン').level, 'warn');
  assert.equal(find(vpn, '証明書の有効期限').level, 'ok');
  assert.equal(find(vpn, '古い暗号方式（TLS 1.0）').level, 'ok');
  assert.ok(vpn.communications.length <= 10, '通信は1入口10回まで');

  // vpn2：SMA の古いバージョンが外から読める → 悪用済みに該当（今すぐ対応）、古いTLS・自己署名は要確認
  const vpn2 = by['vpn2.example.test'];
  assert.equal(vpn2.products[0].version, '10.2.0.2-20sv');
  const v = find(vpn2, 'SonicWall SMA（リモートアクセス装置） の脆弱性');
  assert.equal(v.level, 'danger');
  assert.match(v.what, /ランサムウェア/);
  assert.equal(find(vpn2, '古い暗号方式（TLS 1.0）').level, 'warn');
  assert.equal(find(vpn2, '証明書の発行元').level, 'warn');
  assert.equal(find(vpn2, 'SSH').level, 'warn');

  // old-vpn：SMB（今すぐ対応）、管理画面（今すぐ対応）、期限切れ証明書（要確認）、公開データの指摘（要確認）
  const old = by['old-vpn.example.test'];
  assert.equal(find(old, 'Windows ファイル共有（SMB）').level, 'danger');
  assert.equal(find(old, '機器の管理画面').level, 'danger');
  assert.equal(find(old, '証明書の有効期限').level, 'warn');
  assert.equal(find(old, '公開データが指摘する').level, 'warn');

  // mail：Web の入口がないので接続しない。外から見える古い Exim を照合（今すぐ対応）
  const mail = by['mail.example.test'];
  assert.equal(mail.communications.length, 0, 'Web の入口がなければ接続しない');
  assert.equal(find(mail, 'exim 4.87 の脆弱性').level, 'danger');
  assert.equal(find(mail, 'メール受信（POP3・暗号化なし）').level, 'warn');
  assert.equal(find(mail, '危ない入口の公開').level, 'ok');

  // 「今すぐ対応」には、そのまま使える保守業者への依頼文がある
  for (const x of r.results) for (const f of x.findings.filter((y) => y.level === 'danger')) assert.ok(f.ask, `${f.title} に依頼文がない`);
});

test('http の入口が https に転送していれば OK', async () => {
  const d = await api.discover({ domains: ['example.test'] }, noop);
  const r = await api.checkEntrances({ discoveryId: d.id, names: ['www.example.test'], confirmed: true }, noop);
  assert.equal(find(r.results[0], '暗号化への転送').level, 'ok');
});

test('質問コーナー：入力したバージョンを照合（該当→更新先つき、該当なし→OK＋パスワード変更の確認）', async () => {
  const bad = await api.checkVersion({ productId: 'fortinet-fortigate', version: '7.2.6', where: 'vpn.example.test' });
  assert.equal(bad.findings[0].level, 'danger');
  assert.match(bad.findings[0].todo, /7\.2\.7 以上に更新/);
  const ok = await api.checkVersion({ productId: 'fortinet-fortigate', version: '7.2.7' });
  assert.equal(ok.findings[0].level, 'ok');
  assert.match(ok.findings[0].note, /パスワードを変更/);
  const ivanti = await api.checkVersion({ productId: 'ivanti-connect-secure', version: '22.7R2.3' });
  assert.equal(ivanti.findings[0].level, 'danger', '特定の1版だけが対象の書き方（Ivanti）');
  const none = await api.checkVersion({ productId: 'citrix-netscaler', version: '14.1-29.63' });
  assert.equal(none.findings[0].level, 'warn', 'データにない製品は要確認');
  await assert.rejects(api.checkVersion({ productId: 'fortinet-fortigate', version: '<script>' }), /数字を含む/);
});

test('ネットショップ：ログイン画面を機器の診断と一緒に確認し、通信は合わせて10回まで', async () => {
  const d = await api.discover({ shops: ['https://shop.example.test/login', 'shop2.example.test/login', 'ftp://x.example.test/'] }, () => {});
  assert.equal(d.hosts.find((h) => h.name === 'shop.example.test').shop.url, 'https://shop.example.test/login');
  assert.ok(d.notes.some((n) => /ftp/.test(n) && /読み取れませんでした/.test(n)), '使えないアドレスは黙って捨てない');
  const names = ['shop.example.test', 'shop2.example.test'];
  await assert.rejects(api.checkEntrances({ discoveryId: d.id, names, confirmed: false }, () => {}), /自社のもの/);
  const r = await api.checkEntrances({ discoveryId: d.id, names, confirmed: true }, () => {});
  const good = r.results.find((x) => x.name === names[0]);
  assert.equal(good.isShop, true);
  assert.equal(find(good, 'CAPTCHA').level, 'ok');
  assert.match(find(good, 'CAPTCHA').what, /Cloudflare Turnstile/);
  assert.equal(find(good, 'WAF・CDN').level, 'ok');
  assert.equal(find(good, 'CSP').level, 'ok');
  const bad = r.results.find((x) => x.name === names[1]);
  assert.equal(find(bad, '証明書とホスト名の一致').level, 'warn');
  assert.equal(find(bad, '証明書の発行元').level, 'ok', '名前違いは発行元の問題とは数えない');
  assert.equal(find(bad, 'CAPTCHA').level, 'warn');
  assert.ok(find(bad, 'CAPTCHA').state, '初めての人向けの説明が付く');
  assert.equal(find(bad, 'ソフトの種類・バージョンの表示').level, 'warn');
  for (const x of r.results) {
    assert.ok(x.communications.length <= 10, '通信は合わせて10回まで');
    assert.ok(x.communications.some((c) => c.description.includes('/login')), 'ログイン画面を見た記録が残る');
    assert.equal(x.findings.filter((f) => f.title === '証明書の有効期限').length, 1, '証明書の項目が重ならない');
  }
});

test('ネットショップ：ログイン画面を読めないときは「要確認」にし、守りを確認したことにしない', async () => {
  const http = require('node:http');
  const { shopFindings, parseUrl } = require('../src/main/lib/store-scan');
  const { Budget } = require('../src/main/lib/limits');
  const server = http.createServer((req, res) => {
    if (req.url === '/moved') return res.writeHead(302, { Location: 'https://login.other.test/' }).end();
    if (req.url === '/top') return res.writeHead(200, { 'Content-Type': 'text/html' }).end('<title>トップ</title><p>ようこそ</p>');
    return res.writeHead(404).end('not found');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    for (const [path, text] of [['/none', /404/], ['/moved', /別のホスト（login\.other\.test）/], ['/top', /入力欄が見つかりません/]]) {
      const { findings } = await shopFindings(parseUrl(`http://127.0.0.1:${server.address().port}${path}`), '127.0.0.1', new Budget());
      const f = findings.find((x) => x.title === 'ネットショップのログイン画面');
      assert.equal(f.level, 'warn', path);
      assert.match(f.what, text);
      assert.ok(!findings.some((x) => x.title === 'CAPTCHA' || x.title === 'ログイン情報の送り先'), `${path}：守りの判定を出さない`);
    }
  } finally {
    server.close();
  }
});

test('忘れられた入口：old- などの名前は「検証用・古い機器の可能性」として今も必要かを聞く', async () => {
  const d = await api.discover({ domains: ['example.test'] }, noop);
  assert.equal(d.hosts.find((h) => h.name === 'old-vpn.example.test').forgotten, 'old');
  assert.equal(d.hosts.find((h) => h.name === 'vpn.example.test').forgotten, '');
  const r = await api.checkEntrances({ discoveryId: d.id, names: ['old-vpn.example.test'], confirmed: true }, noop);
  const f = find(r.results[0], '検証用・古い機器の可能性');
  assert.equal(f.level, 'warn');
  assert.match(f.ask, /今も必要/);
});

test('管理画面のアドレス：開ければ「今すぐ対応」、断られれば OK（勝手には探さない）', async () => {
  const d = await api.discover({ adminUrls: ['https://www.example.test/admin/', 'https://www.example.test/secure-admin/'] }, noop);
  const www = d.hosts.find((h) => h.name === 'www.example.test');
  assert.equal(www.adminUrls.length, 2);
  const r = await api.checkEntrances({ discoveryId: d.id, names: ['www.example.test'], confirmed: true }, noop);
  const open = find(r.results[0], '管理画面（www.example.test/admin/）');
  assert.equal(open.level, 'danger');
  assert.match(open.what, /ログイン画面が開けました/);
  assert.match(open.todo, /社外/, '社内から開けているだけかもしれないことを伝える');
  assert.equal(find(r.results[0], '管理画面（www.example.test/secure-admin/）').level, 'ok');
  assert.ok(r.results[0].communications.length <= 10);
});
