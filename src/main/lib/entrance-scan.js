'use strict';
// =====================================================================
// entrance-scan.js … 1つの「入口」（ホスト名）を診断して、結果の項目を作る
//
//   使う情報
//     A. Shodan InternetDB（公開データ）… 外から見えているポート・ソフト。診断対象には接続しない
//     B. このツールの軽い確認（自社確認のチェックを付けた入口だけ）
//        - Web の入口（InternetDB で開いていると分かったもの、最大3つ）に
//          TLS接続して証明書を見て、ログイン画面を1〜2回 GET する
//        - 最初の https の入口で、古いTLS（1.0 / 1.1）を受け付けるか試す
//        すべて確認済みのIPにだけ、1秒以上の間隔を空けて行う（上限は limits.js）
//   ログイン・パスワード送信・ポートスキャン・パスの総当たりは一切しません。
// =====================================================================

const net = require('node:net');
const { Budget, LIMITS } = require('./limits');
const { getTlsInfo, tryOldTls, fetchPage } = require('./net-probe');
const { DANGER, WARN, OK, item, certItems, oldTlsItems, exposureItems } = require('./checks');
const { detectVpn, findProduct, parseCpes } = require('./vpn-detect');
const { loadRules, extractTitle } = require('./signals');
const { portGuide, addItemGuide } = require('./guides');
const { shopFindings } = require('./store-scan');
const vulndb = require('./vulndb');

const HTTP_ONLY_PORTS = new Set([80, 8080]);

// ---------------------------------------------------------------------
// ポート（入口の番号）ごとの結果  … InternetDB の情報だけで作る（接続しない）
// ---------------------------------------------------------------------
function portFindings(where, idb, ip) {
  const rules = loadRules('ports.json');
  const list = [];
  const visible = [];
  if (!idb || idb.notChecked) {
    list.push(item('外から見えている入口', WARN, `未確認：${idb && idb.reason ? idb.reason : '公開データ（InternetDB）を調べていません'}。リモートデスクトップなど危ない入口が開いていても、このツールでは気づけません。`, {
      why: 'このツールはポートスキャン（入口の総当たり）をしないため、公開データがないと開いている入口を確認できません。',
      todo: 'ルーター・ファイアウォールの設定画面で、外から開けている番号（ポート転送・NAT設定）を保守業者と確認してください。',
      ask: `【${where}】このアドレスで、インターネットから開いているポート（ポート転送・NAT設定）の一覧をください。`,
    }));
    return { list, visible };
  }
  if (idb.error) {
    list.push(item('外から見えている入口', WARN, `公開データ（Shodan InternetDB）を取得できませんでした（${idb.error}）。`, {
      todo: 'しばらくしてから、もう一度診断してください。',
    }));
    return { list, visible };
  }
  if (idb.noData) {
    list.push(item('外から見えている入口', WARN, '公開データ（Shodan InternetDB）に、このIPの記録がありません。外から何も見えていないか、まだ調べられていない可能性があります。', {
      why: 'このツールはポートスキャン（入口の総当たり）をしないため、公開データがないと開いている入口を確認できません。',
      todo: 'ルーター・ファイアウォールの設定画面で、外から開けている番号（ポート転送・NAT設定）を保守業者と確認してください。',
    }));
    return { list, visible };
  }
  let dangerCount = 0;
  // CDN（配信の中継サービス）のIPでは、見えている番号の多くは CDN 会社のもの。用途不明の番号は数えない
  const isCdn = (idb.tags || []).includes('cdn');
  for (const port of idb.ports) {
    const known = rules.ports[String(port)];
    const r = known || (isCdn ? { ...rules.unknown, level: 'info', name: 'CDN の入口' } : rules.unknown);
    visible.push({ port, name: r.name, level: r.level });
    if (r.level === 'info') continue;
    if (r.level === 'danger') dangerCount++;
    list.push(item(`${r.name}（${port}番）に、インターネットからつながります`, r.level === 'danger' ? DANGER : WARN,
      `公開データの記録では、${port}番の入口（${r.name}）が、インターネットからの接続を受け付けています。`, {
        ...portGuide(port, ip),
        priority: 3, why: r.risk, todo: r.todo, ask: `【${where}】${r.ask.replace('{port}', port)}`,
        evidence: [`Shodan InternetDB の記録：開いているポート ${idb.ports.join(', ')}`],
      }));
  }
  if (dangerCount === 0) {
    list.push(item('危ない入口の公開', OK, '公開データでは、リモートデスクトップ・ファイル共有・データベースなど侵入に使われやすい入口は見えていません。', {
      evidence: [`Shodan InternetDB の記録：開いているポート ${idb.ports.join(', ') || 'なし'}（公開データは1〜2週間ほど前の状態のことがあります）`],
    }));
  }
  return { list, visible };
}

// ---------------------------------------------------------------------
// バージョンの照合結果を項目にする（自動で分かった場合も、質問コーナーで入力した場合も）
//   product … 製品ルール（id, name, cpe …）、version … 文字、source … 'remote' | 'input' | 'shodan'
// ---------------------------------------------------------------------
function versionFindings(where, product, version, source) {
  const st = vulndb.status();
  // 同じメーカーの似た名前でも、別の機種のデータとは照合しない（例：SMA 1000 は 11 系以降、SMA 100 は 10 系まで）
  const major = vulndb.toNumbers(version)[0];
  const cpes = (product.cpe || []).filter((key) => major >= ((product.cpeMinMajor || {})[key] || 0));
  const r = vulndb.matchVersion(cpes, version);
  const label = source === 'input' ? '入力されたバージョン' : '外から読み取ったバージョン';
  const dataNote = `照合データ：CISA KEV ＋ NVD（${st.builtAt ? st.builtAt.slice(0, 10) : '日付不明'} 時点、悪用済み ${st.kevCount}件）`;

  // 打ち間違いの見張り：「99」「7」「123456」などを、照合せずに「OK」にしてしまわないように
  const nums = vulndb.toNumbers(version);
  const minParts = product.versionMinParts || 2;
  const cannot = (why) => [item(`${product.name} の脆弱性`, WARN, `照合できません：${why}`, {
    todo: `管理画面に表示されているとおりに、省略せず入力してください（例：${product.versionExample || '7.2.8'}）。${(product.versionGuide || [])[0] || ''}`,
    ask: `【${where}】${product.name} のファームウェアのバージョンを、省略せずに教えてください。`,
    evidence: [`${label}：${version}`, dataNote],
  })];
  if (nums.length < minParts) {
    return cannot(`バージョン「${version}」は数字が足りません（この製品は ${minParts}つ以上の数字で表します）。「7」だけでは「7.0.0」なのか「7.2.12」なのか分からないためです。`);
  }
  const majors = vulndb.knownMajors(product.cpe || []);
  if (majors && nums[0] > majors.max) {
    return cannot(`「${nums[0]}」で始まるバージョンは、照合データにありません（データにあるのは ${majors.min}〜${majors.max} 系）。打ち間違いでないか確認してください。本当に新しい系列なら、データを最新に更新してから照合してください。`);
  }
  if (majors && nums[0] < majors.min) {
    return cannot(`「${nums[0]}」で始まるバージョンは、照合データより古い系列です（データにあるのは ${majors.min}〜${majors.max} 系）。打ち間違いでなければ、メーカーのサポートが終わっている可能性が高いので、保守業者に確認してください。`);
  }

  if (r.total === 0) {
    return [item(`${product.name} の脆弱性`, WARN, `照合データに「${product.name}」の悪用済み脆弱性の範囲情報がないため、照合できませんでした。`, {
      evidence: [dataNote], todo: 'メーカーのセキュリティ情報で、このバージョンが最新かを確認してください。',
      ask: `【${where}】${product.name}（${version}）が最新で、既知の脆弱性の修正が当たっているか確認してください。`,
    })];
  }
  if (r.hits.length) {
    const fixed = [...new Set(r.hits.flatMap((h) => h.fixed))].filter(Boolean);
    const sameBranch = pickFixForBranch(version, fixed);
    const ransomware = r.hits.filter((h) => h.ransomware).length;
    const allOnly = r.hits.every((h) => h.allVersions);
    return [item(`${product.name} の脆弱性`, allOnly ? WARN : DANGER,
      `${label}（${version}）は、実際に悪用されている脆弱性 ${r.hits.length}件に当てはまります${ransomware ? `（うち${ransomware}件はランサムウェアの攻撃で使用）` : ''}。`, {
        priority: 1,
        why: 'VPN機器は、ランサムウェアの侵入経路でもっとも多いものです（警察庁の統計で、令和7年は 66.3%）。修正版が出ていても、更新していなければ外から入られます。',
        todo: `${sameBranch ? `${sameBranch} 以上に更新してください。` : 'メーカーの告知を見て、修正済みのバージョンに更新してください。'} 更新したあと、VPN 利用者と管理者のパスワードを変更し、見覚えのないアカウントや設定がないか確認してください（更新前に入られていた場合に備えて）。`,
        ask: `【${where}】${product.name} が ${version} で、悪用済みの脆弱性（${r.hits.slice(0, 5).map((h) => h.cve).join('、')}${r.hits.length > 5 ? ' ほか' : ''}）に該当します。${sameBranch ? `${sameBranch} 以上への` : '修正済みバージョンへの'}更新と、更新後のパスワード変更をお願いします。`,
        evidence: r.hits.slice(0, 12).map((h) => `${h.cve}：${h.name || ''}${h.fixed.length ? `（修正：${h.fixed.join('、')}）` : ''}${h.ransomware ? '［ランサムウェアで使用］' : ''}${h.allVersions ? '［データ上は全バージョンが対象］' : ''}`)
          .concat(r.hits.length > 12 ? [`ほか ${r.hits.length - 12}件`] : [], [dataNote]),
        links: product.psirtUrl ? [{ label: 'メーカーのセキュリティ情報', url: product.psirtUrl }] : [],
      })];
  }
  return [item(`${product.name} の脆弱性`, OK, `${label}（${version}）に当てはまる、悪用済みの脆弱性はありません（この製品の ${r.total}件と照合）。`, {
    evidence: [dataNote],
    note: 'パッチ（修正）を当てたあと、VPN の利用者・管理者のパスワードを変更しましたか？ 修正前に盗まれたパスワードがあると、パッチ後でも入られます。',
  })];
}

// 修正版の候補から、今のバージョンと同じ系列（先頭の2つの数字が同じ）のものを選ぶ
function pickFixForBranch(version, fixed) {
  const head = (v) => (String(v).match(/\d+/g) || []).slice(0, 2).join('.');
  const same = fixed.filter((f) => !/より新しい/.test(f) && head(f) === head(version));
  const pool = same.length ? same : [];
  return pool.sort((a, b) => vulndb.compareVersions(b, a))[0] || '';
}

// ---------------------------------------------------------------------
// 管理画面のアドレスが、このパソコンから開けるか（入力されたURLを1〜2回 GET するだけ）
//   当てずっぽうで /admin などを探しに行くことはしない
// ---------------------------------------------------------------------
async function adminUrlFinding(host, adminUrl, ip, budget) {
  const u = new URL(adminUrl);
  const isHttps = u.protocol === 'https:';
  const target = { host: host.name.toLowerCase(), port: Number(u.port) || (isHttps ? 443 : 80), protocol: isHttps ? 'https' : 'http', url: u.href };
  const title = `管理画面（${u.host}${u.pathname}）`;
  const recheck = 'このパソコンが社内のネットにつながっている場合、社内からは開けるのが普通です。社外（スマホのテザリングなど）からも同じ結果になるか確かめてください。';
  let page;
  try {
    page = await fetchPage(target, ip, budget, 2);
  } catch (err) {
    const code = err.code || err.message;
    if (/ECONNREFUSED|ETIMEDOUT|ECONNRESET|EHOSTUNREACH/.test(code)) {
      return item(title, OK, `このパソコンからは接続できませんでした（${code}）。`, { note: recheck, evidence: [adminUrl] });
    }
    return item(title, WARN, `開けるか確認できませんでした（${code}）。`, { evidence: [adminUrl] });
  }
  const last = page.visits[page.visits.length - 1];
  const ev = [`見たページ：${page.visits.map((v) => `${v.url}（${v.status}）`).join(' → ')}`];
  if (page.status === 401 || page.status === 403) {
    return item(title, OK, `アクセスを断られました（HTTP ${page.status}）。接続元の制限などが効いている可能性があります。`, { note: recheck, evidence: ev });
  }
  if (page.status === 404) {
    return item(title, WARN, 'ページが見つかりませんでした（HTTP 404）。URL が正しいか確認してください。', { evidence: ev });
  }
  if (page.status >= 200 && page.status < 400) {
    const hasPassword = /<input\b[^>]*type\s*=\s*["']?password/i.test(page.body);
    return item(title, DANGER, `このパソコンから管理画面${hasPassword ? 'のログイン画面' : ''}が開けました。インターネットの誰からでも開ける状態の可能性があります。`, {
      priority: 2,
      why: '管理画面はパスワードを当てられたり、使い回しのパスワードで入られたりすると、全部のお客さんの情報を持ち出されます。開ける人を絞るのがいちばん確実な守りです。',
      todo: `管理画面を社内や決まった場所（IPアドレス）からしか開けないように制限し、多要素認証を付けてください。${recheck}`,
      ask: `【${last.url}】管理画面がインターネットから開ける状態のようです。接続元を社内（決まったIPアドレス）に制限し、多要素認証を設定してください。`,
      evidence: ev,
    });
  }
  return item(title, WARN, `開けるか判断できませんでした（HTTP ${page.status}）。`, { evidence: ev });
}

// バージョンが分からないときの項目
function unknownVersionFinding(where, product) {
  const c = vulndb.countForProduct(product.cpe || []);
  return item(`${product.name} のバージョン`, WARN, 'バージョンが外から分からないため、脆弱性があるか確認できていません。アプリの「質問コーナー」で入力すると照合できます。', {
    why: c.count ? `この製品には、実際に悪用された脆弱性が ${c.count}件あります${c.ransomware ? `（うち${c.ransomware}件はランサムウェアで使用）` : ''}。更新が遅れていると、そのまま侵入されます。` : '',
    todo: '機器の管理画面でバージョンを確認し、アプリの「質問コーナー」に入力してください。',
    ask: `【${where}】${product.name} のファームウェアのバージョンを教えてください。最新の修正が当たっているかも確認をお願いします。`,
    evidence: c.recent.map((x) => `${x.cve}（KEV追加 ${x.added}）：${x.name || ''}`),
  });
}

// ---------------------------------------------------------------------
// checkHost … 1つの入口を診断する（自社確認チェック済みの入口だけが渡される）
// ---------------------------------------------------------------------
async function checkHost(host, progress = () => {}) {
  const budget = new Budget();
  const where = host.name;
  const ip = host.ip;
  const findings = [];
  const pages = [];
  const products = []; // 判別できた製品（質問コーナーで使う）

  // ---- A. 公開データ（接続しない） -------------------------------------
  const { list: portList, visible } = portFindings(where, host.internetdb, ip);
  findings.push(...portList);

  // InternetDB が見たソフト（cpe）のバージョン → 照合
  const cpeInfos = parseCpes(host.internetdb ? host.internetdb.cpes : []);
  for (const c of cpeInfos) {
    if (c.product && !products.some((p) => p.id === c.product.id)) products.push({ ...c.product, version: c.version, versionSource: c.version ? 'shodan' : '' });
    if (!c.product && c.version) {
      const r = vulndb.matchVersion([c.key], c.version);
      if (r.hits.length) {
        findings.push(item(`${c.key.split(':')[1]} ${c.version} の脆弱性`, DANGER,
          `外から見えている表示では、${c.key.split(':')[1]} ${c.version} が動いていて、悪用済みの脆弱性 ${r.hits.length}件に当てはまります。`, {
            priority: 2,
            why: '公開データ（Shodan）が記録した表示に基づきます。古い表示が残っているだけの場合もありますが、多くは更新漏れです。',
            todo: 'このソフトを最新版に更新してください。',
            ask: `【${where}】${c.key.split(':')[1]} ${c.version} が動いているようです。最新版への更新をお願いします（${r.hits.slice(0, 3).map((h) => h.cve).join('、')}）。`,
            evidence: r.hits.slice(0, 8).map((h) => `${h.cve}：${h.name || ''}`),
          }));
      }
    }
  }
  // InternetDB が「この脆弱性があるかもしれない」と記録しているもの（推測）
  const kevGuesses = (host.internetdb ? host.internetdb.vulns : []).filter((id) => vulndb.cveInfo(id));
  if (kevGuesses.length) {
    findings.push(item('公開データが指摘する悪用済みの脆弱性（推測）', WARN,
      `公開データ（Shodan）は、このIPに悪用済みの脆弱性 ${kevGuesses.length}件がある可能性を記録しています。`, {
        why: '表示されているバージョンからの推測なので、外れていることもあります。ただし当たっていれば、すでに攻撃の対象リストに載っている状態です。',
        todo: '下のCVE番号を保守業者に伝え、該当するか確認してもらってください。',
        ask: `【${where}】公開データで ${kevGuesses.slice(0, 5).join('、')} の可能性が指摘されています。該当するか確認をお願いします。`,
        evidence: kevGuesses.slice(0, 10).map((id) => `${id}：${(vulndb.cveInfo(id) || {}).name || ''}`),
      }));
  }

  // 名前から見て、検証用・テスト用・古い版の入口らしい
  if (host.forgotten) {
    findings.push(item('検証用・古い機器の可能性', WARN, `「${host.forgotten}」を含む名前で、検証用・テスト用・古い版の機器のようです。今も必要ですか？`, {
      priority: 3,
      why: '検証用や古い機器は、作ったまま忘れられ、更新や守りが本番より甘くなりがちです。テスト環境に本物の顧客データを置いていたために流出した例もあります（楽天証券、2026年11月の報道）。',
      todo: '今も使っているか確認し、使っていなければ止めてください。使っているなら、社内からだけ開けるようにし、本物のお客さんのデータを置かないでください。',
      ask: `【${where}】この機器（検証用・古い版のようです）は今も必要ですか？不要なら停止を、必要なら接続元の制限と、本番データを置いていないかの確認をお願いします。`,
      links: [{ label: '楽天証券の件（ITmedia NEWS、2026年11月17日）', url: 'https://www.itmedia.co.jp/news/article/2611/17/2000003275/' }],
    }));
  }

  // ---- B. 軽い確認（接続する） -----------------------------------------
  // 管理画面のアドレス（入力された場合だけ）：外から開けてしまうかを確かめる
  for (const adminUrl of (host.adminUrls || []).slice(0, 2)) {
    findings.push(await adminUrlFinding(host, adminUrl, ip, budget));
  }
  // ネットショップのログイン画面（入力された場合だけ）
  if (host.shop) {
    progress(`${where} のログイン画面を確認しています`);
    const { page, findings: shopList } = await shopFindings(host.shop, ip, budget);
    findings.push(...shopList);
    pages.push(page ? { port: host.shop.port, visits: page.visits, title: page.title } : { port: host.shop.port, error: 'ネットショップのログイン画面を取得できませんでした' });
  }
  // 確かめる Web の入口：入力でポートが指定されていればそれ、InternetDB で開いている Web の番号、なければ 443
  const portRules = loadRules('ports.json').ports;
  let webPorts = [];
  if (host.port) webPorts.push(host.port);
  if (host.shop) webPorts.push(host.shop.port);
  if (host.internetdb && !host.internetdb.noData && !host.internetdb.error && !host.internetdb.notChecked) {
    const open = host.internetdb.ports.filter((p) => portRules[String(p)] && portRules[String(p)].web);
    open.sort((a, b) => (a === 443 ? -1 : b === 443 ? 1 : HTTP_ONLY_PORTS.has(a) - HTTP_ONLY_PORTS.has(b)));
    webPorts.push(...open);
  } else if (!webPorts.length) {
    webPorts.push(443);
  }
  webPorts = [...new Set(webPorts)].slice(0, LIMITS.MAX_WEB_PORTS);

  let oldTlsDone = false;
  for (const port of webPorts) {
    const isHttps = host.shop && host.shop.port === port ? host.shop.protocol === 'https' : !HTTP_ONLY_PORTS.has(port);
    const target = {
      host: host.name.toLowerCase(), port, protocol: isHttps ? 'https' : 'http',
      url: `${isHttps ? 'https' : 'http'}://${net.isIPv6(host.name) ? `[${host.name}]` : host.name}:${port}/`,
    };
    const label = `${where}:${port}`;
    progress(`${label} を確認しています`);
    let tlsInfo = null;
    let tlsError = '';
    if (isHttps) {
      try {
        tlsInfo = await getTlsInfo(target, ip, budget);
      } catch (err) {
        tlsError = err.code || err.message;
      }
    }
    // つながらない入口は、ここで次へ（公開データが古いこともある）
    if (isHttps && !tlsInfo && /ECONNREFUSED|ETIMEDOUT|ECONNRESET|EHOSTUNREACH/.test(tlsError)) {
      pages.push({ port, error: `接続できませんでした（${tlsError}）` });
      continue;
    }
    const pageFindings = isHttps ? certItems(label, tlsInfo, tlsError, true) : [];
    if (tlsInfo && !oldTlsDone) {
      oldTlsDone = true;
      const r10 = await tryOldTls(target, ip, 'TLSv1', budget);
      const r11 = await tryOldTls(target, ip, 'TLSv1.1', budget);
      pageFindings.push(...oldTlsItems(label, [{ version: 'TLSv1', ...r10 }, { version: 'TLSv1.1', ...r11 }]));
    }
    let page = null;
    try {
      page = await fetchPage(target, ip, budget, 2);
    } catch (err) {
      pages.push({ port, error: `ページを取得できませんでした（${err.code || err.message}）`, tls: tlsInfo });
      if (isHttps) findings.push(...pageFindings.map((f) => ({ ...f, title: `${f.title}（${port}番）` })));
      if (err.name === 'BudgetError') {
        findings.push(item(`Webページの確認（${port}番）`, WARN, '通信回数の上限に達したため、このページは確認できませんでした。', {
          todo: '入力した管理画面のアドレスを減らして、もう一度診断してください。',
        }));
      }
      continue;
    }
    if (!isHttps) {
      // http の入口：https へ転送していれば問題なし、そのまま表示していれば暗号化なし
      if (page.visits.some((v) => v.url.startsWith('https://'))) {
        pageFindings.push(item('暗号化への転送', OK, `http（${port}番）で来た人を https へ転送しています。`));
      } else {
        pageFindings.push(...certItems(label, null, '', false));
      }
    }
    pageFindings.push(...exposureItems(label, page.headers));
    const detection = detectVpn(page);
    if (detection.product) {
      const existing = products.find((p) => p.id === detection.product.id);
      if (existing) {
        if (!existing.version && detection.version) Object.assign(existing, { version: detection.version, versionSource: 'remote' });
      } else {
        products.push({ ...detection.product, version: detection.version, versionSource: detection.version ? 'remote' : '', port });
      }
    }
    if (detection.adminHits.length) {
      pageFindings.push(item('機器の管理画面に、インターネットからつながります', DANGER, `${label} は、機器の管理画面（設定画面）のようです。`, {
        priority: 2,
        why: '管理画面は、脆弱性を突かれたりパスワードを当てられたりすると、機器そのものを乗っ取られます。外から見える必要はありません。',
        todo: 'インターネット側（WAN側）からの管理画面へのアクセスを無効にし、管理は社内からだけにしてください。',
        ask: `【${label}】機器の管理画面に、インターネットからつながります。WAN側からの管理アクセスを無効にしてください。`,
        evidence: detection.adminHits,
      }));
    }
    pages.push({
      port, url: target.url, status: page.status, visits: page.visits, title: extractTitle(page.body),
      notFollowed: page.notFollowed, tls: tlsInfo ? { protocol: tlsInfo.protocol, issuer: tlsInfo.issuer, validTo: tlsInfo.validTo } : null,
      product: detection.product ? detection.product.name : '', evidence: detection.evidence,
    });
    // 同じ名前の項目が複数ポートで出ないよう、2つ目以降のポートは番号を付ける
    findings.push(...pageFindings.map((f) => (port === webPorts[0] ? f : { ...f, title: `${f.title}（${port}番）` })));
  }

  // ---- 製品とバージョン ----------------------------------------------
  for (const p of products) {
    const full = findProduct(p.id) || p;
    if (p.version) findings.push(...versionFindings(where, full, p.version, p.versionSource === 'input' ? 'input' : 'remote'));
    else findings.push(unknownVersionFinding(where, full));
  }

  // VPN 欄に入れた・名前が VPN らしいのに、製品を見分けられなかったとき：自分で調べてもらう
  const looksVpn = host.vpnInput || /vpn|remote-?access/i.test(String(host.name).split('.')[0]);
  if (!products.length && looksVpn) {
    findings.push(item('VPN 機器の製品を見分けられませんでした', WARN,
      `${where} は VPN の入口のようですが、どのメーカーの何という製品かを、外からは見分けられませんでした。製品が分からないと、古いバージョンのまま危ない状態かを確かめられません。`, {
        priority: 2,
        why: 'VPN 機器は、ランサムウェアの侵入口でもっとも多い場所です（警察庁の統計で、令和7年は 66.3%）。製品とバージョンが分かれば、実際に悪用されている弱点に当てはまるかを照合できます。',
        todo: 'メーカーと製品名を調べてください（アプリの「質問コーナー」の「VPN 機器のメーカーと製品名の調べ方」に手順があります）。分かったら、同じ場所の「診断で見つからなかった機器のバージョンも照合する」で製品を選び、バージョンを入れて照合してください。一覧にない製品なら、メーカーのセキュリティ情報で、今のバージョンに直していない弱点がないかを確かめてください。',
        ask: `【${where}】VPN 機器のメーカー・型番・ファームウェアのバージョンを教えてください。あわせて、今のバージョンに修正版が出ている脆弱性がないか確認し、あれば更新をお願いします。`,
      }));
  }

  return {
    name: host.name, ip, from: host.from, isShop: !!host.shop, visiblePorts: visible,
    products: products.map((p) => ({ id: p.id, name: p.name, version: p.version || '', versionSource: p.versionSource || '', versionGuide: p.versionGuide, versionExample: p.versionExample })),
    pages, findings: findings.map((f) => addItemGuide(f, ip)), communications: budget.log, checkedAt: new Date().toISOString(),
  };
}

module.exports = { checkHost, versionFindings, portFindings, pickFixForBranch };
