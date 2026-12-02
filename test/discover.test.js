'use strict';
// =====================================================================
// discover.test.js … 会社の機器を探す部分のテスト（作り物の公開サービスを使う。通信なし）
// =====================================================================

const test = require('node:test');
const assert = require('node:assert/strict');
const { discover, useProviders, fetchCertSpotter, LIMITS } = require('../src/main/lib/discover');
const { portFindings } = require('../src/main/lib/entrance-scan');
const world = require('./fixtures/test-world');

test('IPv6 しかない入口は「未確認」にして、黙って素通りさせない', async () => {
  useProviders(world.providers);
  const d = await discover({ domains: ['example.test'] });
  const v6 = d.hosts.find((h) => h.name === 'v6.example.test');
  assert.equal(v6.ip, '::1');
  assert.equal(v6.internetdb.notChecked, true);
  const f = portFindings(v6.name, v6.internetdb).list[0];
  assert.equal(f.level, 'warn');
  assert.match(f.what, /未確認/);
  assert.ok(f.ask, '保守業者への依頼文がある');
});

test('調べる上限を超えたIPは「未確認」にして、画面にも知らせる', async () => {
  const n = LIMITS.MAX_IPS + 5;
  const names = Array.from({ length: n }, (_, i) => ({ name: `h${i}.big.test`, lastCertUntil: '' }));
  useProviders({
    allowPrivate: true,
    internetdbIntervalMs: 0,
    ctNames: async () => ({ source: '作り物', names, truncated: '' }),
    resolve: async (name) => { if (!/^h\d+\./.test(name)) throw new Error('not found'); return [`198.51.${Math.floor(Number(name.slice(1).split('.')[0]) / 250)}.${Number(name.slice(1).split('.')[0]) % 250}`]; },
    internetdb: async (ip) => ({ ip, ports: [443], cpes: [], tags: [], vulns: [], hostnames: [] }),
  });
  const d = await discover({ domains: ['big.test'] });
  const unchecked = d.hosts.filter((h) => h.internetdb && h.internetdb.notChecked);
  assert.equal(unchecked.length, 5);
  assert.ok(d.notes.some((x) => /未確認/.test(x)));
});

test('Cert Spotter は after= で最後のページまで読む', async () => {
  const pages = [[{ id: '1', dns_names: ['a.x.test'] }, { id: '2', dns_names: ['b.x.test'] }], [{ id: '3', dns_names: ['new.x.test'] }], []];
  const asked = [];
  const r = await fetchCertSpotter('x.test', async (url) => { asked.push(url); return pages[asked.length - 1]; });
  assert.equal(r.items.length, 3);
  assert.equal(r.truncated, '');
  assert.match(asked[1], /after=2/);
  assert.match(asked[2], /after=3/);
});

test('Cert Spotter が途中で失敗したら、読めた分を使い「途中で止まった」と知らせる', async () => {
  let i = 0;
  const r = await fetchCertSpotter('x.test', async () => {
    i++;
    if (i === 1) return [{ id: '1', dns_names: ['a.x.test'] }];
    throw new Error('HTTP 429');
  });
  assert.equal(r.items.length, 1);
  assert.match(r.truncated, /途中で止まりました/);
});

test('検証用・古い機器らしい名前の見分け（紛らわしい名前は対象外）', () => {
  const { forgottenWord } = require('../src/main/lib/discover');
  assert.equal(forgottenWord('stg2.example.co.jp'), 'stg2');
  assert.equal(forgottenWord('vpn-old.example.co.jp'), 'old');
  assert.equal(forgottenWord('api-v1.example.co.jp'), 'v1');
  for (const n of ['vpn.example.co.jp', 'devops.example.co.jp', 'contest.example.co.jp', 'latest.example.co.jp', 'example.co.jp']) assert.equal(forgottenWord(n), '', n);
});

test('Gmail などの無料メールのドメインは調べず、理由を知らせる', async () => {
  const asked = [];
  useProviders({ allowPrivate: true, ctNames: async (d) => { asked.push(d); return { source: '作り物', names: [], truncated: '' }; }, resolve: async () => { throw new Error('nf'); }, internetdb: async () => null });
  const d = await discover({ domains: ['yamada@gmail.com'], hosts: ['https://shop.example.test'] });
  assert.ok(!asked.includes('gmail.com'), '公開記録に gmail.com を問い合わせない');
  assert.deepEqual(asked, ['example.test'], 'ホームページのアドレスから会社のドメインを取り出して探す');
  assert.ok(d.notes.some((n) => /無料のメールサービス/.test(n)));
  assert.ok(d.hosts.some((h) => h.name === 'shop.example.test'), 'ホームページのアドレスは調べる');
});

test('ホームページ・VPN のアドレスから会社のドメインを取り出す（他社のサービスの住所からは探さない）', async () => {
  const { companyDomainOf } = require('../src/main/lib/discover');
  assert.deepEqual(companyDomainOf('www.example.co.jp'), { domain: 'example.co.jp' });
  assert.deepEqual(companyDomainOf('www.example.co.jp', 'site'), { domain: 'example.co.jp' });
  // 病院・支社ごとに名前が分かれている組織は、グループ全体まで広げない
  assert.deepEqual(companyDomainOf('hamamatsuh.johas.go.jp', 'site'), { domain: 'hamamatsuh.johas.go.jp', wide: 'johas.go.jp' });
  assert.deepEqual(companyDomainOf('vpn.hamamatsuh.johas.go.jp'), { domain: 'hamamatsuh.johas.go.jp', wide: 'johas.go.jp' });
  assert.deepEqual(companyDomainOf('vpn.example.co.jp'), { domain: 'example.co.jp' });
  for (const n of ['foo.xsrv.jp', 'foo.myshopify.com', 'foo.fortiddns.com', 'foo.github.io', 'p1.tokyo.ocn.ne.jp']) assert.ok(companyDomainOf(n).shared, n);
  assert.deepEqual(companyDomainOf('203.0.113.10'), {});

  const asked = [];
  useProviders({ allowPrivate: true, ctNames: async (d) => { asked.push(d); return { source: '作り物', names: [], truncated: '' }; }, resolve: async () => { throw new Error('nf'); }, internetdb: async () => null });
  const d = await discover({ hosts: ['https://www.example.co.jp/', 'vpn.example.co.jp:10443', 'office.fortiddns.com'], shops: ['https://shop.example-store.jp/login'] });
  assert.deepEqual(asked, ['example.co.jp', 'example-store.jp']);
  assert.ok(d.notes.some((n) => /fortiddns\.com/.test(n) && /他社のサービス/.test(n)));
  assert.ok(d.hosts.some((h) => h.name === 'office.fortiddns.com'), '入れたアドレスそのものは調べる');
});

test('ホームページが「病院名.グループ.go.jp」のときは、その病院の名前の範囲だけ探す', async () => {
  const asked = [];
  useProviders({ allowPrivate: true, ctNames: async (d) => { asked.push(d); return { source: '作り物', names: [], truncated: '' }; }, resolve: async () => { throw new Error('nf'); }, internetdb: async () => null });
  const d = await discover({ sites: ['https://hamamatsuh.johas.go.jp/index.html'] });
  assert.deepEqual(asked, ['hamamatsuh.johas.go.jp']);
  assert.ok(d.notes.some((n) => n.includes('johas.go.jp」全体')), 'グループ全体は探していないと知らせる');
  assert.ok(d.hosts.some((h) => h.name === 'hamamatsuh.johas.go.jp'), 'ホームページそのものは一覧に入る');
});

test('他社のサービスと決めるのは、名前の別名の登録がサービス会社を指しているときだけ（CDN・クラウドだけでは決めない）', async () => {
  const { saasOf } = require('../src/main/lib/discover');
  assert.equal(saasOf('shops.myshopify.com'), 'myshopify.com');
  assert.equal(saasOf('example.cybozu.com.'), 'cybozu.com');
  for (const t of ['d111.cloudfront.net', 'example.co.jp.cdn.cloudflare.net', 'ec2-1-2-3-4.compute.amazonaws.com', 'mycybozu.com']) assert.equal(saasOf(t), '', t);

  useProviders({
    allowPrivate: true,
    ctNames: async () => ({ source: '作り物', names: [{ name: 'news.example.co.jp' }, { name: 'www.example.co.jp' }], truncated: '' }),
    resolve: async () => ['198.51.100.7'],
    internetdb: async (ip) => ({ ip, ports: [443], cpes: [], tags: ['cdn'], vulns: [], hostnames: [] }),
    cname: async (n) => (n.startsWith('news.') ? 'example.hubspot.net' : 'd111.cloudfront.net'),
    internetdbIntervalMs: 0,
  });
  const d = await discover({ domains: ['example.co.jp'], shops: ['https://shop.example.co.jp/login'] });
  const of = (n) => d.hosts.find((h) => h.name === n);
  assert.equal(of('news.example.co.jp').hidden, true, '他社のサービスを指す名前は一覧から外す');
  assert.ok(!of('www.example.co.jp').hidden, 'CDN を使っているだけなら外さない');
});
