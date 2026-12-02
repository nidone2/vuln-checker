'use strict';
// =====================================================================
// discover.js … 会社の「入口」を見つける（こちらからは診断対象に一切接続しない）
//
//   ① 証明書の公開記録（crt.sh、だめなら Cert Spotter）に会社のドメインを問い合わせる
//      → その会社のために発行された証明書の名前の一覧（vpn.〜、old-vpn.〜 など）が分かる
//   ② それぞれの名前を、IPアドレスに変える（名前解決）
//   ③ IPアドレスを Shodan InternetDB（公開データ）に問い合わせる
//      → そのIPで、インターネットから何の入口（ポート）が見えているかが分かる
//
//   ここでは診断対象の機器に接続しません。問い合わせるのは公開サービスだけです。
// =====================================================================

const dns = require('node:dns').promises;
const net = require('node:net');
const { getJson, getJsonRetry } = require('./http-json');
const { loadRules } = require('./signals');
const { parseUrl } = require('./store-scan');
const { parse: parseHost } = require('tldts'); // 「www.example.co.jp → example.co.jp」を正しく取り出す（co.jp なども分かる）

const LIMITS = Object.freeze({
  MAX_NAMES: 1000,    // 見つけた名前のうち、調べる最大数（名前解決だけなので多くてもよい）
  MAX_IPS: 500,       // InternetDB に問い合わせる最大IP数
  MAX_SHOPS: 3, // ネットショップのログイン画面を何件まで受け付けるか
  DNS_CONCURRENCY: 8, // 名前解決を同時に何件まで行うか
});

// ---------------------------------------------------------------------
// 入力された「ドメイン」をきれいにする
//   info@example.co.jp → example.co.jp、https://www.example.co.jp/ → example.co.jp
// ---------------------------------------------------------------------
function normalizeDomain(input) {
  let s = String(input || '').trim().toLowerCase();
  if (s.includes('@')) s = s.split('@').pop();
  s = s.replace(/^[a-z]+:\/\//, '').split(/[/?#:]/)[0].replace(/^www\./, '').replace(/\.$/, '');
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s)) return null;
  return s;
}

// ---------------------------------------------------------------------
// 「忘れられた入口」らしい名前か（検証用・テスト用・古い版）
//   dev. stg. test. old- api-v1. のような名前は、作ったまま放置されやすく、
//   本番より守りが甘いことが多い。見つけたら「今も必要？」と聞く
//   戻り値：当たった言葉（例 'stg'）、当たらなければ ''
// ---------------------------------------------------------------------
const FORGOTTEN_WORDS = ['dev', 'develop', 'development', 'stg', 'stage', 'staging', 'test', 'tests', 'testing', 'tst', 'qa', 'uat',
  'demo', 'sandbox', 'sbx', 'old', 'legacy', 'bak', 'backup', 'tmp', 'temp', 'beta', 'alpha', 'preview', 'trial', 'kensho', 'kenshou', 'v1'];
function forgottenWord(name) {
  const labels = String(name).toLowerCase().split('.');
  if (labels.length < 3) return ''; // example.co.jp のようなドメインそのものは対象外
  for (const label of labels.slice(0, -2)) {
    // 「stg」「stg2」「old-vpn」「vpn-old」「api-v1」のように、言葉が区切られて入っているか
    for (const part of label.split('-')) {
      const word = part.replace(/\d+$/, '');
      if (FORGOTTEN_WORDS.includes(word) || FORGOTTEN_WORDS.includes(part)) return part;
    }
  }
  return '';
}

// ---------------------------------------------------------------------
// 無料のメールサービスのドメイン（Gmail など）。会社のものではないので調べない
// ---------------------------------------------------------------------
const FREE_MAIL_DOMAINS = ['gmail.com', 'googlemail.com', 'yahoo.co.jp', 'yahoo.com', 'ymail.ne.jp', 'outlook.com', 'outlook.jp', 'hotmail.com', 'hotmail.co.jp', 'live.jp', 'live.com', 'msn.com',
  'icloud.com', 'me.com', 'mac.com', 'docomo.ne.jp', 'ezweb.ne.jp', 'au.com', 'softbank.ne.jp', 'i.softbank.jp', 'ymobile.ne.jp', 'nifty.com', 'biglobe.ne.jp', 'so-net.ne.jp',
  'ocn.ne.jp', 'plala.or.jp', 'dion.ne.jp', 'aol.com', 'proton.me', 'protonmail.com', 'zoho.com', 'gmx.com', 'mail.com'];
function isFreeMailDomain(domain) {
  return FREE_MAIL_DOMAINS.includes(String(domain || '').toLowerCase());
}

// ---------------------------------------------------------------------
// 他社のサービスのドメイン（レンタルサーバ・ホームページ作成・ネットショップ作成・
// 機器メーカーの無料の住所サービス・回線会社など）。
// 「foo.xsrv.jp」の xsrv.jp はその会社のものではないので、ここから機器を探さない
// （探すと、そのサービスを使っている大勢の会社の機器が出てきてしまう）
// ---------------------------------------------------------------------
const SHARED_SERVICE_DOMAINS = [
  // レンタルサーバ
  'xsrv.jp', 'lolipop.jp', 'heteml.jp', 'heteml.net', 'coreserver.jp', 'wpx.jp', 'kagoya.net', 'conoha.io', 'sakura.ne.jp', 'fc2.com', 'fc2.net',
  // ホームページ・ブログ作成
  'jimdo.com', 'jimdofree.com', 'jimdosite.com', 'wix.com', 'wixsite.com', 'studio.site', 'wordpress.com', 'peraichi.com', 'goope.jp', 'webnode.jp',
  'weebly.com', 'squarespace.com', 'crayonsite.com', 'crayonsite.net', 'hatenablog.com', 'hatenablog.jp', 'livedoor.blog', 'seesaa.net', 'cocolog-nifty.com',
  'blogspot.com', 'ameblo.jp', 'note.com', 'google.com',
  // ネットショップ作成
  'stores.jp', 'thebase.in', 'thebase.com', 'base.shop', 'base.ec', 'shopify.com', 'myshopify.com', 'shopserve.jp', 'makeshop.jp', 'ocnk.net', 'raku-uru.jp',
  'colorme-shop.jp', 'shop-pro.jp', 'future-shop.jp',
  // 社内連絡・業務のクラウドサービス
  'cybozu.com', 'kintone.com', 'worksmobile.com', 'chatwork.com', 'slack.com', 'office.com', 'microsoftonline.com', 'sharepoint.com', 'outlook.office365.com',
  'zoom.us', 'box.com', 'dropbox.com', 'salesforce.com', 'force.com',
  // クラウド
  'amazonaws.com', 'cloudfront.net', 'azurewebsites.net', 'herokuapp.com', 'firebaseapp.com', 'web.app', 'pages.dev', 'netlify.app', 'vercel.app', 'github.io', 'gitlab.io',
  // 機器メーカー・無料の住所サービス（VPN の接続先によく使われる）
  'fortiddns.com', 'netvolante.jp', 'synology.me', 'myqnapcloud.com', 'asuscomm.com', 'ddns.net', 'no-ip.com', 'no-ip.org', 'dyndns.org', 'duckdns.org',
  'dynu.net', 'mydns.jp', 'ieserver.net', 'dip.jp', 'ddo.jp',
  // 回線会社
  'bbtec.net', 'nuro.jp', 'au-net.ne.jp', 'nttpc.ne.jp', 'enabler.ne.jp',
];

// ---------------------------------------------------------------------
// 他社が運営しているサービス（サイボウズ・Shopify・メール配信など）
//   名前の「別名の登録（CNAME）」がここを指していれば、中身はそのサービス会社の設備。
//   AWS・Cloudflare などの「借りて自社のものを置く」場所は入れない（中身は自社のもののことが多い）
// ---------------------------------------------------------------------
const SAAS_DOMAINS = [
  // 社内連絡・業務
  'cybozu.com', 'kintone.com', 'worksmobile.com', 'chatwork.com', 'slack.com', 'office.com', 'office365.com', 'microsoftonline.com', 'sharepoint.com',
  'outlook.com', 'zoom.us', 'box.com', 'dropbox.com', 'salesforce.com', 'force.com', 'zendesk.com', 'freshdesk.com', 'hubspot.com', 'hubspot.net', 'hs-sites.com',
  // ネットショップ作成
  'shopify.com', 'myshopify.com', 'base.shop', 'base.ec', 'thebase.in', 'thebase.com', 'stores.jp', 'makeshop.jp', 'shopserve.jp', 'colorme-shop.jp', 'shop-pro.jp',
  'future-shop.jp', 'ocnk.net', 'raku-uru.jp',
  // ホームページ・ブログ作成
  'wix.com', 'wixdns.net', 'wixsite.com', 'jimdo.com', 'jimdofree.com', 'jimdosite.com', 'wordpress.com', 'hatenablog.com', 'hatenablog.jp', 'note.com', 'studio.site',
  'peraichi.com', 'squarespace.com', 'webflow.io', 'ghost.io', 'googlehosted.com',
  // メール配信
  'mailchimp.com', 'mcsv.net', 'sendgrid.net', 'benchmarkemail.com',
];

// 別名の登録（CNAME）の行き先が、他社のサービスなら、そのサービスのドメインを返す（違えば ''）
function saasOf(target) {
  const t = String(target || '').toLowerCase().replace(/\.$/, '');
  return SAAS_DOMAINS.find((d) => t === d || t.endsWith(`.${d}`)) || '';
}

// アドレスから、会社の名前（どの範囲で探すか）を取り出す
//   kind = 'site'（ホームページ）… 先頭の www. だけ外す
//     www.example.co.jp       → example.co.jp
//     hamamatsuh.johas.go.jp  → hamamatsuh.johas.go.jp（病院や支社ごとに名前が分かれている組織。
//                                johas.go.jp まで広げると、別の病院まで出てきてしまう）
//   kind = 'device'（VPN・ネットショップ・管理画面）… 先頭の1つ（vpn. shop. など）を外す
//     vpn.example.co.jp       → example.co.jp
//     vpn.hamamatsuh.johas.go.jp → hamamatsuh.johas.go.jp
//   どちらも、登録された名前（example.co.jp・johas.go.jp）より短くはしない。
//   wide … もっと広く探すときの名前（取り出した名前より広い場合だけ）
//   foo.xsrv.jp  → { shared: 'xsrv.jp' }（他社のサービスなので探さない）
//   203.0.113.10 → {}（IPアドレスには名前がない）
function companyDomainOf(hostname, kind = 'device') {
  const name = String(hostname || '').toLowerCase().replace(/\.$/, '');
  const p = parseHost(name, { allowPrivateDomains: true });
  if (!p.domain || p.isIp) return {};
  // isPrivate … 「foo.github.io」のように、サービス会社がお客さんごとに分けて貸している住所
  if (p.isPrivate) return { shared: p.publicSuffix };
  if (SHARED_SERVICE_DOMAINS.includes(p.domain) || SAAS_DOMAINS.includes(p.domain) || FREE_MAIL_DOMAINS.includes(p.domain)) return { shared: p.domain };
  let base = kind === 'site' ? name.replace(/^www\d*\./, '') : name.split('.').slice(1).join('.');
  if (!(base === p.domain || base.endsWith(`.${p.domain}`))) base = p.domain;
  return base === p.domain ? { domain: base } : { domain: base, wide: p.domain };
}

// 社内用（インターネットからは届かない）アドレスかどうか
function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
  }
  return /^(::1|fc|fd|fe80)/i.test(ip);
}

// ---------------------------------------------------------------------
// 本物の問い合わせ先（テストモードでは test-world.js の作り物に差し替える）
// ---------------------------------------------------------------------
const realProviders = {
  // 証明書の公開記録から、名前の一覧を得る
  async ctNames(domain) {
    const names = new Map(); // 名前 → 最後に発行された証明書の期限
    const add = (name, notAfter) => {
      const n = String(name).trim().toLowerCase().replace(/^\*\./, '');
      // 「testexample.com」のような別のドメインを拾わないよう、点で区切って比べる
      if (!(n === domain || n.endsWith(`.${domain}`)) || /[^a-z0-9.-]/.test(n)) return;
      const prev = names.get(n);
      if (!prev || (notAfter && notAfter > prev)) names.set(n, notAfter || prev || '');
    };
    let source = 'crt.sh';
    let crtOk = false;
    try {
      const list = await getJsonRetry(`https://crt.sh/?q=${encodeURIComponent('%.' + domain)}&output=json`, { timeoutMs: 60000, maxBytes: 40_000_000 });
      for (const c of list || []) for (const n of String(c.name_value).split('\n')) add(n, c.not_after);
      crtOk = names.size > 0;
    } catch {
      /* 下で Cert Spotter に聞く */
    }
    let truncated = '';
    if (!crtOk) {
      // crt.sh が混んでいる・空だったときは Cert Spotter に聞く（結果は何回かに分かれて返る）
      source = 'Cert Spotter';
      const r = await fetchCertSpotter(domain, getJson);
      for (const c of r.items) for (const n of c.dns_names || []) add(n, c.not_after);
      truncated = r.truncated;
    }
    return { source, truncated, names: [...names.entries()].map(([name, lastCertUntil]) => ({ name, lastCertUntil })) };
  },

  async resolve(name) {
    const list = await dns.lookup(name, { all: true, verbatim: true });
    return [...new Set(list.map((x) => x.address))].sort((a, b) => net.isIP(a) - net.isIP(b));
  },

  async internetdb(ip) {
    return getJson(`https://internetdb.shodan.io/${encodeURIComponent(ip)}`, { timeoutMs: 20000, maxBytes: 1_000_000 });
  },

  // 別名の登録（CNAME）の行き先。なければ null
  async cname(name) {
    try { return (await dns.resolveCname(name))[0] || null; } catch { return null; }
  },
};

// ---------------------------------------------------------------------
// Cert Spotter から、全部のページを読む
//   1回で返るのは一部だけ。最後に受け取った id を after= に付けて、続きを頼む。
//   古い順に返るので、途中でやめると「新しい機器ほど漏れる」。だから最後まで読む。
//   上限（CERTSPOTTER_MAX_PAGES）に達した・途中で失敗したときは、truncated に理由を入れて画面に出す
// ---------------------------------------------------------------------
const CERTSPOTTER_MAX_PAGES = 50;
async function fetchCertSpotter(domain, getter) {
  const base = `https://api.certspotter.com/v1/issuances?domain=${encodeURIComponent(domain)}&include_subdomains=true&expand=dns_names`;
  const items = [];
  let after = '';
  for (let page = 0; page < CERTSPOTTER_MAX_PAGES; page++) {
    let list;
    try {
      list = await getter(after ? `${base}&after=${encodeURIComponent(after)}` : base, { timeoutMs: 60000, maxBytes: 20_000_000 });
    } catch (err) {
      if (!items.length) throw err; // 1ページ目から失敗したら、呼び出し元でエラーとして扱う
      return { items, truncated: `証明書の公開記録の取得が途中で止まりました（${err.message}）。${items.length}件までの記録で探しています。新しい機器が漏れている可能性があるので、時間をおいてもう一度探してください。` };
    }
    if (!Array.isArray(list) || list.length === 0) return { items, truncated: '' };
    items.push(...list);
    after = list[list.length - 1].id;
    if (!after) return { items, truncated: '' };
  }
  return { items, truncated: `証明書の公開記録が多いため、${items.length}件で読むのをやめました。新しい機器が漏れている可能性があります。` };
}

let providers = realProviders;
// 社内用のIPでも調べてよいか（練習用の会社だけ。テストでは true で全部許す）
const allowPrivate = (ip) => (typeof providers.allowPrivate === 'function' ? providers.allowPrivate(ip) : !!providers.allowPrivate);
function useProviders(p) {
  providers = { ...realProviders, cname: async () => null, ...p }; // テスト用の作り物では、CNAME を本物に聞かない
}

// 同時に n 件ずつ処理する小さな道具
async function mapLimit(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) {
      const k = i++;
      out[k] = await fn(items[k], k);
    }
  }));
  return out;
}

// ---------------------------------------------------------------------
// discover … 会社の機器を見つける（画面の「会社の機器を探す」ボタン）
//   input: { domains: ['example.co.jp'], hosts: ['vpn.example.co.jp:10443'], ips: ['203.0.113.10'] }
//   progress: 進み具合を画面に知らせる関数
// ---------------------------------------------------------------------
async function discover(input, progress = () => {}) {
  const notes = [];
  const queries = []; // 外部サービスに何を問い合わせたか（画面に表示する）
  const hostMap = new Map(); // 名前 → { name, from, port, lastCertUntil }

  let domains = [...new Set((input.domains || []).map(normalizeDomain).filter(Boolean))];
  const free = domains.filter(isFreeMailDomain);
  if (free.length) notes.push(`${free.join('、')} は無料のメールサービスのドメインで、会社のものではないため調べていません。ホームページやVPNのアドレスを入れると、そこから調べられます。`);
  domains = domains.filter((d) => !isFreeMailDomain(d));

  // ホームページ・VPN・ネットショップ・管理画面のアドレスからも、会社のドメインを取り出して探す
  //   （www.example.co.jp を入れれば、vpn.example.co.jp など会社の名前がついた機器がまとめて見つかる）
  const derived = new Map(); // ドメイン → 取り出したもとのアドレス
  const shared = new Map();  // 他社のサービスのアドレス → そのサービスのドメイン
  const wide = new Map();     // 取り出した名前 → もっと広く探すときの名前
  const sources = [...(input.sites || []).map((s) => [s, 'site']), ...[...(input.hosts || []), ...(input.shops || []), ...(input.adminUrls || [])].map((s) => [s, 'device'])];
  for (const [raw, kind] of sources) {
    const s = String(raw).trim();
    if (!s) continue;
    let name;
    try { name = new URL(/^[a-z]+:\/\//i.test(s) ? s : `https://${s}`).hostname.toLowerCase().replace(/^\[|\]$/g, ''); } catch { continue; }
    const c = companyDomainOf(name, kind);
    if (c.shared) shared.set(name, c.shared);
    else if (c.domain && !domains.includes(c.domain) && !derived.has(c.domain)) {
      derived.set(c.domain, name);
      if (c.wide) wide.set(c.domain, c.wide);
    }
  }
  for (const [name, svc] of shared) notes.push(`「${name}」は他社のサービス（${svc}）の住所なので、そこから会社の機器は探していません（入れたアドレスそのものは調べます）。会社のメールアドレスがあれば、それも入れてください。`);
  domains.push(...derived.keys());
  if (domains.length > 5) notes.push(`会社のドメインが多いため、${domains.slice(0, 5).join('、')} の5件で探しました（${domains.slice(5).join('、')} は探していません）。`);
  domains = domains.slice(0, 5);
  for (const [d, from] of derived) {
    if (!domains.includes(d)) continue;
    notes.push(wide.has(d)
      ? `「${from}」から、「${d}」とその下の名前がついた機器を探しました。「${wide.get(d)}」全体は、同じグループの別の組織（別の病院・支社など）も含むことがあるため探していません。グループ全体が自社なら、「ほかにも分かるものがある場合」の「ほかのドメイン」に ${wide.get(d)} を入れてください。`
      : `「${from}」から会社のドメイン「${d}」を取り出し、会社の名前がついた機器を探しました。`);
  }
  for (const d of domains) {
    progress(`インターネット上の公開記録から、「${d}」の名前がついた機器を探しています`);
    try {
      const r = await providers.ctNames(d);
      queries.push({ service: r.source, sent: d });
      if (r.truncated) notes.push(`「${d}」：${r.truncated}`);
      for (const n of r.names) if (!hostMap.has(n.name)) hostMap.set(n.name, { name: n.name, from: '証明書の公開記録', lastCertUntil: n.lastCertUntil });
      if (!hostMap.has(d)) hostMap.set(d, { name: d, from: '入力したドメイン' });
    } catch (err) {
      notes.push(`「${d}」の証明書の公開記録を取得できませんでした（${err.message}）。しばらくしてからもう一度試してください。`);
      hostMap.set(d, { name: d, from: '入力したドメイン' });
    }
  }
  // 手で入力された入口（URL・ホスト名）
  const vpnInputs = new Set(input.hosts || []); // VPN 欄に入れたもの
  for (const raw of [...(input.sites || []), ...(input.hosts || [])]) {
    const s = String(raw).trim();
    if (!s) continue;
    let u;
    try { u = new URL(/^[a-z]+:\/\//i.test(s) ? s : `https://${s}`); } catch { notes.push(`「${s}」は読み取れませんでした。`); continue; }
    const name = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    const prev = hostMap.get(name) || {};
    hostMap.set(name, { ...prev, name, entered: true, vpnInput: prev.vpnInput || vpnInputs.has(raw), from: prev.from ? `${prev.from}・入力` : '入力した機器', port: Number(u.port) || prev.port });
  }
  // 管理画面のアドレス（入れたい人だけ）。外から開けてしまうかを、診断のときに1回だけ確かめる
  for (const raw of (input.adminUrls || []).slice(0, 5)) {
    const s = String(raw).trim();
    if (!s) continue;
    let u;
    try { u = new URL(/^[a-z]+:\/\//i.test(s) ? s : `https://${s}`); } catch { notes.push(`管理画面のアドレス「${s}」は読み取れませんでした。`); continue; }
    if (!/^https?:$/.test(u.protocol) || u.username || u.password) { notes.push(`管理画面のアドレス「${s}」は使えません（https:// か http:// で、IDやパスワードを含めないでください）。`); continue; }
    u.hash = '';
    const name = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    const prev = hostMap.get(name) || {};
    hostMap.set(name, {
      ...prev, name, entered: true, from: prev.from ? `${prev.from}・管理画面` : '入力した管理画面',
      adminUrls: [...new Set([...(prev.adminUrls || []), u.href])],
    });
  }

  // ネットショップのログイン画面（ある会社だけ）。診断のときに、ほかの確認と一緒に見る
  const shops = (input.shops || []).map((s) => String(s).trim()).filter(Boolean);
  if (shops.length > LIMITS.MAX_SHOPS) notes.push(`ネットショップのログイン画面は ${LIMITS.MAX_SHOPS}件までです。残りの ${shops.length - LIMITS.MAX_SHOPS}件は確認しません。`);
  for (const s of shops.slice(0, LIMITS.MAX_SHOPS)) {
    let target;
    try { target = parseUrl(s); } catch (err) { notes.push(`ネットショップのログイン画面「${s}」は読み取れませんでした。${err.message}`); continue; }
    const prev = hostMap.get(target.host) || {};
    if (prev.shop) { notes.push(`「${target.host}」のログイン画面は1つだけ確認します（${prev.shop.url}）。`); continue; }
    hostMap.set(target.host, { ...prev, name: target.host, entered: true, from: prev.from ? `${prev.from}・ネットショップ` : '入力したネットショップ', shop: target });
  }

  let hosts = [...hostMap.values()];
  for (const h of hosts) h.forgotten = forgottenWord(h.name);
  if (hosts.length > LIMITS.MAX_NAMES) {
    notes.push(`見つかった名前が多いため、${LIMITS.MAX_NAMES}件までを表示しています。`);
    hosts = hosts.slice(0, LIMITS.MAX_NAMES);
  }

  // ② 名前解決
  progress(`見つかった ${hosts.length}件の住所（IPアドレス）を調べています`);
  await mapLimit(hosts, LIMITS.DNS_CONCURRENCY, async (h) => {
    if (net.isIP(h.name)) { h.ips = [h.name]; return; }
    try {
      h.ips = await providers.resolve(h.name);
    } catch {
      h.ips = [];
    }
    // 別名の登録（CNAME）が他社のサービスを指していれば、中身はそのサービス会社の設備
    if (h.ips.length) {
      const target = await providers.cname(h.name);
      const svc = target ? (providers.saasOf || saasOf)(target) : '';
      if (svc) { h.cname = target; h.otherService = svc; }
    }
  });

  // 見つけただけの名前で、他社のサービスを指しているものは一覧に出さない（自社では診断できないため）
  //   入力されたもの（ネットショップなど）は、印を付けて残す
  const hiddenHosts = hosts.filter((h) => h.otherService && !h.entered);
  for (const h of hiddenHosts) h.hidden = true;
  if (hiddenHosts.length) {
    const svcs = [...new Set(hiddenHosts.map((h) => h.otherService))];
    notes.push(`他社のサービス（${svcs.slice(0, 3).join('、')}${svcs.length > 3 ? ' など' : ''}）につながっている名前 ${hiddenHosts.length}件は、そのサービス会社の設備なので一覧から外しました。`);
  }

  // 入力された固定IP
  for (const ip of (input.ips || []).map((s) => String(s).trim()).filter(Boolean)) {
    if (!net.isIP(ip)) { notes.push(`「${ip}」はIPアドレスとして読み取れませんでした。`); continue; }
    if (!hosts.some((h) => h.name === ip)) hosts.push({ name: ip, entered: true, from: '入力した固定IP', ips: [ip] });
  }

  // ③ InternetDB（IPごと）
  const ips = [...new Set(hosts.filter((h) => !h.hidden).flatMap((h) => (h.ips || []).filter((ip) => net.isIPv4(ip))))];
  const allPublic = ips.filter((ip) => allowPrivate(ip) || !isPrivateIp(ip));
  const publicIps = allPublic.slice(0, LIMITS.MAX_IPS);
  if (allPublic.length > publicIps.length) {
    notes.push(`IPアドレスが多いため、公開データ（InternetDB）で調べたのは ${LIMITS.MAX_IPS}件までです。残りの ${allPublic.length - publicIps.length}件は「未確認」と表示します。`);
  }
  const idb = {};
  progress(`それぞれの機器で、インターネットから何が見えているかを調べています（${publicIps.length}件）`);
  let idbDone = 0;
  await mapLimit(publicIps, 2, async (ip) => {
    try {
      const r = await providers.internetdb(ip);
      idb[ip] = r ? { ports: r.ports || [], cpes: r.cpes || [], tags: r.tags || [], vulns: r.vulns || [], hostnames: r.hostnames || [] } : { ports: [], cpes: [], tags: [], vulns: [], hostnames: [], noData: true };
      queries.push({ service: 'Shodan InternetDB', sent: ip });
    } catch (err) {
      idb[ip] = { error: err.message, ports: [], cpes: [], tags: [], vulns: [], hostnames: [] };
    }
    idbDone += 1;
    if (idbDone % 10 === 0) progress(`それぞれの機器で、インターネットから何が見えているかを調べています（${idbDone} / ${publicIps.length}件）`);
    await new Promise((r) => setTimeout(r, providers.internetdbIntervalMs ?? 300)); // 公開サービスに負担をかけないよう間をあける
  });

  // 並べ替え：IPがある → 危ない入口がありそう → 名前順
  for (const h of hosts) {
    h.ip = (h.ips || []).find((ip) => net.isIPv4(ip)) || (h.ips || [])[0] || '';
    h.private = h.ip ? isPrivateIp(h.ip) && !allowPrivate(h.ip) : false;
    h.internetdb = h.ip ? idb[h.ip] || null : null;
    // 公開データを調べられなかった入口は「未確認」の印を付ける（黙って素通りさせない）
    if (h.ip && !h.private && !h.internetdb) {
      h.internetdb = {
        notChecked: true, ports: [], cpes: [], tags: [], vulns: [], hostnames: [],
        reason: net.isIPv6(h.ip) ? 'IPv6（新しい形式）のアドレスしかなく、公開データ（InternetDB）では調べられません' : `調べる数の上限（${LIMITS.MAX_IPS}件）を超えたため、公開データ（InternetDB）を調べていません`,
      };
    }
  }
  // 並べ替え：危ない入口が見えている → IPがある → 開いている入口が多い → 名前順
  const portRules = loadRules('ports.json').ports;
  const dangerCount = (h) => (h.internetdb ? h.internetdb.ports.filter((p) => portRules[String(p)] && portRules[String(p)].level === 'danger').length : 0);
  const portCount = (h) => (h.internetdb ? h.internetdb.ports.length : 0);
  hosts.sort((a, b) => (dangerCount(b) - dangerCount(a)) || (!!b.ip - !!a.ip) || (portCount(b) - portCount(a)) || a.name.localeCompare(b.name));

  return { domains, hosts, notes, queries, checkedAt: new Date().toISOString() };
}

module.exports = { discover, companyDomainOf, saasOf, SAAS_DOMAINS, SHARED_SERVICE_DOMAINS, normalizeDomain, isPrivateIp, isFreeMailDomain, FREE_MAIL_DOMAINS, useProviders, realProviders, fetchCertSpotter, forgottenWord, LIMITS };
