'use strict';
// =====================================================================
// api.js … 画面から呼べる機能の一覧（ここが画面と診断処理の境目）
//
//   アプリ（Electron）でも、開発用のブラウザ版（scripts/dev-web.js）でも、
//   この同じ関数を呼びます。画面からは「名前」と「入力」だけが届きます。
//
//   守りの約束をここで強制します
//     - 診断（接続する確認）は、直前の「会社の機器を探す」で見つかった・入力された機器だけ
//     - 「選んだ機器は、自社のものです」の確認（confirmed: true）がないと始めない
//     - 一度に動かす診断は1つだけ、1回に最大 MAX_TARGETS 件
// =====================================================================

const crypto = require('node:crypto');
const { LIMITS } = require('./lib/limits');
const path = require('node:path');
const { discover, useProviders, realProviders, saasOf, FREE_MAIL_DOMAINS } = require('./lib/discover');
const { checkHost, versionFindings } = require('./lib/entrance-scan');
const { listProducts, findProduct } = require('./lib/vpn-detect');
const vulndb = require('./lib/vulndb');
const { useTestCa, isUsingTestCa } = require('./lib/net-probe');

let testMode = false;
let lastDiscovery = null;      // 直前の「会社の機器を探す」の結果
let busy = false;

function userError(message) {
  return Object.assign(new Error(message), { userFacing: true });
}

async function oneAtATime(fn) {
  if (busy) throw userError('別の診断が動いています。終わってからもう一度押してください。');
  busy = true;
  try { return await fn(); } finally { busy = false; }
}

// テストモード：作り物の世界（test/fixtures/test-world.json）とテスト用の認証局を使う
function enableTestMode(rootDir, options = {}) {
  testMode = true;
  const world = require(path.join(rootDir, 'test', 'fixtures', 'test-world.js'));
  useProviders(world.providers);
  useTestCa(path.join(rootDir, 'dummy', 'certs', 'test-ca.pem'));
  // ダミーサーバも一緒に起動する（すでに npm run dummy で動いていれば、そちらを使う）
  if (!options.noDummy) {
    require(path.join(rootDir, 'dummy', 'dummy-servers.js')).startDummies()
      .catch((err) => { if (err.code !== 'EADDRINUSE') console.error('ダミーサーバを起動できませんでした：', err.message); });
  }
}

// 練習用の架空の会社「テスト商事」（tesuto-shoji.test、practice/）
//   普段のアプリのまま、テスト商事のアドレスを入れたときだけ、このPCの中の作り物を相手にする。
//   それ以外のアドレスは、本物の公開サービスに問い合わせる（切り替えの操作はいらない）。
function usePracticeCompany(rootDir) {
  const world = require(path.join(rootDir, 'practice', 'world.js'));
  const started = () => world.ensureStarted().catch((err) => console.error('練習用の会社を起動できませんでした：', err.message));
  useProviders({
    allowPrivate: (ip) => world.isPracticeIp(ip),
    async ctNames(domain) {
      if (!world.isPracticeName(domain)) return realProviders.ctNames(domain);
      await started();
      return world.providers.ctNames(domain);
    },
    async resolve(name) {
      if (!world.isPracticeName(name)) return realProviders.resolve(name);
      await started();
      return world.providers.resolve(name);
    },
    async internetdb(ip) {
      return world.isPracticeIp(ip) ? world.providers.internetdb(ip) : realProviders.internetdb(ip);
    },
    async cname(name) {
      return world.isPracticeName(name) ? world.providers.cname(name) : realProviders.cname(name);
    },
    saasOf: (target) => world.vendorOf(target) || saasOf(target),
  });
  // 練習用の会社の証明書は、練習用の会社のIPに繋ぐときだけ信頼する
  useTestCa(path.join(rootDir, 'dummy', 'certs', 'test-ca.pem'), (ip) => world.isPracticeIp(ip));
}
usePracticeCompany(path.join(__dirname, '..', '..'));

// 画面の「番号の札」用：ポートごとの危険度と短い名前（例 3389 → danger, RDP）
function portLevels() {
  const { loadRules } = require('./lib/signals');
  const out = {};
  for (const [port, r] of Object.entries(loadRules('ports.json').ports)) {
    const abbr = /（([A-Za-z0-9 ]+)[）・]/.exec(r.name);
    out[port] = { level: r.level, name: r.name, short: abbr ? abbr[1] : r.name.replace(/（.*$/, '') };
  }
  return out;
}

const api = {
  // 画面の初期表示に使う情報
  async info() {
    return {
      limits: LIMITS,
      testMode,
      testCa: isUsingTestCa(),
      vulndb: vulndb.status(),
      products: listProducts(),
      ports: portLevels(),
      freeMailDomains: FREE_MAIL_DOMAINS,
    };
  },

  // ① 会社の機器を探す（診断対象には接続しない。公開サービスへの問い合わせと名前解決だけ）
  async discover(input, progress) {
    const domains = Array.isArray(input.domains) ? input.domains.slice(0, 5) : [];
    const hosts = Array.isArray(input.hosts) ? input.hosts.slice(0, 20) : [];
    const sites = Array.isArray(input.sites) ? input.sites.slice(0, 20) : [];
    const ips = Array.isArray(input.ips) ? input.ips.slice(0, 20) : [];
    const adminUrls = Array.isArray(input.adminUrls) ? input.adminUrls.slice(0, 5) : [];
    const shops = Array.isArray(input.shops) ? input.shops.slice(0, 20) : [];
    if (!shops.length && !sites.length && !domains.length && !hosts.length && !ips.length && !adminUrls.length) throw userError('VPN・ホームページ・ネットショップ・会社のメールアドレスのうち、分かるものを1つ以上入力してください。');
    return oneAtATime(async () => {
      const result = await discover({ domains, sites, hosts, ips, adminUrls, shops }, progress);
      result.id = crypto.randomBytes(8).toString('hex');
      lastDiscovery = result;
      return result;
    });
  },

  // ② 選んだ機器を診断する（自社確認が必須）
  async checkEntrances({ discoveryId, names, confirmed }, progress) {
    if (confirmed !== true) throw userError('「選んだ機器は、自社のものです」にチェックを入れてください。');
    if (!lastDiscovery || lastDiscovery.id !== discoveryId) throw userError('もう一度「会社の機器を探す」からやり直してください。');
    const picked = lastDiscovery.hosts.filter((h) => (names || []).includes(h.name) && h.ip && !h.private && !h.hidden);
    if (!picked.length) throw userError('診断する機器を1つ以上選んでください。');
    if (picked.length > LIMITS.MAX_TARGETS) throw userError(`一度に診断できるのは ${LIMITS.MAX_TARGETS}件までです。`);
    return oneAtATime(async () => {
      // 同じ住所（IPアドレス）の機器は1台ずつ、違う住所の機器は同時に診断する
      //   （1台あたりの通信の上限と間隔はそのまま。相手の1台に通信が重ならないようにする）
      const groups = new Map();
      picked.forEach((h, i) => { if (!groups.has(h.ip)) groups.set(h.ip, []); groups.get(h.ip).push(i); });
      const queue = [...groups.values()];
      const results = new Array(picked.length);
      let done = 0;
      const tell = (name, m) => progress(`診断しています（${done} / ${picked.length}件 終わりました）　${name}：${m}`);
      await Promise.all(Array.from({ length: Math.min(LIMITS.PARALLEL_HOSTS, queue.length) }, async () => {
        while (queue.length) {
          for (const i of queue.shift()) {
            tell(picked[i].name, '始めます');
            results[i] = await checkHost(picked[i], (m) => tell(picked[i].name, m));
            done += 1;
          }
        }
      }));
      return { results, vulndb: vulndb.status(), checkedAt: new Date().toISOString() };
    });
  },

  // ③ 質問コーナー：入力されたバージョンを照合する（通信なし）
  async checkVersion({ productId, version, where }) {
    const product = findProduct(String(productId || ''));
    if (!product) throw userError('製品を選んでください。');
    const v = String(version || '').trim();
    if (!vulndb.isValidVersion(v)) throw userError('バージョンは数字を含む形で入力してください（例：7.2.8）。');
    return { findings: versionFindings(String(where || product.name), product, v, 'input') };
  },

  // 脆弱性データを最新にする（CISA と NVD から取得。送るデータはなし）
  async updateVulnDb(_input, progress) {
    if (testMode) throw userError('テストモードでは外部と通信しません。');
    return oneAtATime(() => vulndb.update(progress));
  },
};

module.exports = { api, enableTestMode, userError };
