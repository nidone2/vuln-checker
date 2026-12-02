'use strict';
// =====================================================================
// company.js … 練習用の架空の会社「株式会社テスト商事」（tesuto-shoji.test）
//
//   脆弱性チェッカーを、本物の会社に使う前に試すための「作り物の会社」です。
//   すべて自分のPCの中（127.0.0.21〜40）で動き、外からは見えません。
//   ここに、会社の機器（ホスト）・開いている入口（ポート）・わざと仕込んだ問題を
//   まとめて書いてあります。サーバの起動も、作り物の公開データもここから作ります。
//
//   仕込んだ問題の答えは practice/正解表.md にあります（先に見ないで試すのがおすすめ）。
// =====================================================================

const DOMAIN = 'tesuto-shoji.test';

// ---------------------------------------------------------------------
// ページの部品
// ---------------------------------------------------------------------
function page(title, inner) {
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>${title}</title></head>
<body style="font-family:sans-serif;max-width:620px;margin:40px auto;line-height:1.7">
<p style="background:#fde68a;padding:8px">演習用の架空の会社「テスト商事」のダミー画面です（本物ではありません）</p>
${inner}
</body></html>`;
}
const loginForm = (action, user = 'ユーザー名', button = 'ログイン') => `<form action="${action}" method="post">
  <label>${user} <input name="username"></label><br>
  <label>パスワード <input type="password" name="password"></label><br>
  <button>${button}</button></form>`;
const html = (body, headers = {}) => ({ status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', ...headers }, body });
const json = (obj, headers = {}) => ({ status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers }, body: JSON.stringify(obj) });
const redirect = (location) => ({ status: 302, headers: { Location: location }, body: '' });
const notFound = () => ({ status: 404, headers: { 'Content-Type': 'text/plain' }, body: '404' });

// よくできたサイトが返すヘッダ
const GOOD_HEADERS = {
  'Strict-Transport-Security': 'max-age=31536000',
  'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'",
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

// ---------------------------------------------------------------------
// 会社の機器の一覧
//   ip        … この機器の住所（自分のPCの中）
//   ports     … インターネットから見えている入口（作り物の公開データ InternetDB が返す）
//   cpes/tags/vulns … 作り物の公開データが返す、そのほかの情報
//   web       … 実際に動かす Web サーバ（ポート番号 → { tls, cert, handle(path) }）
//   banners   … 実際に待ち受けるだけの入口（データベースなど。使用中なら起動しない）
//   role      … どんな機器か（社内メモ・正解表の説明用）
// ---------------------------------------------------------------------
const HOSTS = {
  // ---- 社員用 VPN（FortiGate 風）。管理画面まで外に出ている ----------------
  [`vpn.${DOMAIN}`]: {
    ip: '127.0.0.21', role: '社員用VPN（FortiGate風、ファームウェア 7.2.6）',
    ports: [10443, 8443], cpes: [], tags: [], vulns: [],
    web: {
      10443: {
        cert: 'localhost-ok',
        handle(path) {
          if (path === '/') return redirect('/remote/login?lang=ja');
          if (path.startsWith('/remote/login')) {
            return html(page('SSL-VPN', `<link rel="stylesheet" href="/css/ftnt-fortinet-grid.css"><h1>テスト商事 SSL-VPN</h1>${loginForm('/remote/logincheck')}`),
              { 'Set-Cookie': 'SVPNCOOKIE=; path=/; secure; httponly', 'Strict-Transport-Security': 'max-age=31536000' });
          }
          return notFound();
        },
      },
      8443: { // 問題：機器の管理画面がインターネットから見える
        cert: 'localhost-ok',
        handle(path) {
          if (path === '/') return redirect('/login');
          if (path.startsWith('/login')) return html(page('FortiGate', `<h1>FortiGate 管理画面</h1>${loginForm('/logincheck', '管理者')}`));
          return notFound();
        },
      },
    },
  },

  // ---- 保守業者用の VPN（SonicWall SMA 風）。古いまま放置 ----------------------
  [`hoshu.${DOMAIN}`]: {
    ip: '127.0.0.22', role: '保守業者が会社に入るためのVPN（SonicWall SMA風、10.2.0.2）。業者が設置し、社内では誰も管理していない',
    ports: [443], cpes: [], tags: [], vulns: [],
    web: {
      443: {
        cert: 'selfsigned', oldTls: true,
        handle(path) {
          if (path === '/') return redirect('/cgi-bin/welcome');
          if (path.startsWith('/cgi-bin/welcome')) {
            return html(page('Virtual Office', `<h1>Virtual Office</h1>${loginForm('/cgi-bin/userLogin')}<footer>SMA 100 Series Firmware Version: 10.2.0.2-20sv</footer>`),
              { Server: 'SonicWALL SSL-VPN Web Server', 'X-Powered-By': 'PHP/5.6.40' });
          }
          return notFound();
        },
      },
    },
  },

  // ---- 社長のPC（リモートデスクトップが外から直接つながる） -------------------
  [`remote.${DOMAIN}`]: {
    ip: '127.0.0.23', role: '社長が自宅から使うPC。リモートデスクトップを直接インターネットに出している',
    ports: [3389], cpes: [], tags: [], vulns: [],
    banners: { 3389: '' },
  },

  // ---- ファイル共有の NAS -----------------------------------------------
  [`nas.${DOMAIN}`]: {
    ip: '127.0.0.24', role: '共有フォルダのNAS。ルーターのポート転送でファイル共有が外に出ている',
    ports: [445, 5000], cpes: [], tags: [], vulns: [],
    banners: { 5000: 'NAS DSM\r\n' },
  },

  // ---- データベース（ネットショップの会員情報） ---------------------------
  [`db.${DOMAIN}`]: {
    ip: '127.0.0.25', role: 'ネットショップの会員データベース（MySQL）。外から直接つながる',
    ports: [3306], cpes: ['cpe:/a:mysql:mysql:5.7.30'], tags: [], vulns: [],
    banners: { 3306: 'J\u0000\u0000\u0000\n5.7.30-log\u0000' },
  },

  // ---- メールサーバ（古い Exim） ------------------------------------------
  [`mail.${DOMAIN}`]: {
    ip: '127.0.0.26', role: '社内のメールサーバ。古いソフト（Exim 4.87）のまま',
    ports: [25, 110, 587, 993], cpes: ['cpe:/a:exim:exim:4.87'], tags: [], vulns: [],
    banners: { 25: '220 mail.tesuto-shoji.test ESMTP Exim 4.87\r\n', 110: '+OK POP3 ready\r\n' },
  },

  // ---- 会社のホームページ（CDN 経由。ここはよくできている） -------------------
  [`www.${DOMAIN}`]: {
    ip: '127.0.0.27', role: '会社のホームページ。CDN経由で、設定はよい',
    ports: [80, 443], cpes: [], tags: ['cdn'], vulns: [],
    web: {
      443: { cert: 'localhost-ok', handle: () => html(page('株式会社テスト商事', '<h1>株式会社テスト商事</h1><p>雑貨の販売をしています。</p>'), { Server: 'cloudflare', 'CF-RAY': '0123456789abcdef-NRT', ...GOOD_HEADERS }) },
      80: { plain: true, handle: (path) => redirect(`https://www.${DOMAIN}${path}`) },
    },
  },

  // ---- ネットショップ（CAPTCHA なし、管理画面が誰でも開ける） ------------------
  [`shop.${DOMAIN}`]: {
    ip: '127.0.0.28', role: 'ネットショップ（自社で運用）。会員ログインあり、CAPTCHAなし。管理画面が /admin/ で誰でも開ける',
    ports: [443], cpes: [], tags: [], vulns: [],
    web: {
      443: {
        cert: 'localhost-ok',
        handle(path) {
          const h = { Server: 'Apache/2.4.29 (Ubuntu)', 'X-Powered-By': 'PHP/7.2.24', 'Strict-Transport-Security': 'max-age=31536000' };
          if (path.startsWith('/admin')) return html(page('ショップ管理画面', `<h1>テスト商事ストア 管理画面</h1>${loginForm('/admin/login', '管理者ID')}`), h);
          if (path === '/' || path.startsWith('/login')) return html(page('会員ログイン | テスト商事ストア', `<h1>会員ログイン</h1>${loginForm('/login', 'メールアドレス')}`), h);
          return notFound();
        },
      },
    },
  },

  // ---- ショップの検証環境（本物の会員データのコピーが置かれたまま） --------------
  [`stg.${DOMAIN}`]: {
    ip: '127.0.0.29', role: 'ショップの検証環境。リニューアルのとき制作会社が作ったまま。本物の会員データのコピーが入っている',
    ports: [443, 8080], cpes: [], tags: [], vulns: [],
    web: {
      443: { cert: 'expired', handle: () => html(page('【検証】テスト商事ストア', `<h1>【検証環境】会員ログイン</h1>${loginForm('/login', 'メールアドレス')}`), { Server: 'Apache/2.4.29 (Ubuntu)' }) },
      8080: { plain: true, handle: () => html(page('【検証】テスト商事ストア', `<h1>【検証環境】会員ログイン（暗号化なし）</h1>${loginForm('/login', 'メールアドレス')}`), { Server: 'Apache/2.4.29 (Ubuntu)' }) },
    },
  },

  // ---- スマホアプリの紹介ページ（よくできている） ----------------------------
  [`app.${DOMAIN}`]: {
    ip: '127.0.0.30', role: 'Androidアプリ「テスト商事アプリ」の紹介・ダウンロードページ',
    ports: [443], cpes: [], tags: [], vulns: [],
    web: { 443: { cert: 'localhost-ok', handle: () => html(page('テスト商事アプリ', '<h1>テスト商事アプリ</h1><p>Google Play で配信中（ダミー）</p>'), GOOD_HEADERS) } },
  },

  // ---- アプリが使う今の API（よくできている） --------------------------------
  [`api.${DOMAIN}`]: {
    ip: '127.0.0.31', role: 'アプリが使うAPI（今の版）',
    ports: [443], cpes: [], tags: [], vulns: [],
    web: { 443: { cert: 'localhost-ok', handle: () => json({ service: 'tesuto-shoji api', version: 2 }, GOOD_HEADERS) } },
  },

  // ---- 古い版の API（アプリの旧版のために残したまま） ------------------------
  [`api-v1.${DOMAIN}`]: {
    ip: '127.0.0.32', role: 'アプリ旧版のためのAPI。新版に移ったあとも止めていない。古い部品のまま',
    ports: [443], cpes: ['cpe:/a:apache:http_server:2.4.29'], tags: [], vulns: [],
    web: { 443: { cert: 'localhost-ok', handle: () => json({ service: 'tesuto-shoji api', version: 1 }, { Server: 'Apache/2.4.29 (Ubuntu)', 'X-Powered-By': 'PHP/7.0.33' }) } },
  },

  // ---- 事務所のルーター（管理画面と Telnet が外に出ている） -------------------
  [`router.${DOMAIN}`]: {
    ip: '127.0.0.33', role: '事務所のルーター。初期設定のまま、管理画面とTelnetが外から見える',
    ports: [80, 23], cpes: [], tags: [], vulns: [],
    web: { 80: { plain: true, handle: () => html(page('管理者ログイン', `<h1>ルーター 管理者ログイン</h1>${loginForm('/login.cgi', '管理者')}`)) } },
    banners: { 23: 'Router login: ' },
  },

  // ---- 委託先：メール配信サービス（他社の設備。診断してはいけない） -------------
  [`news.${DOMAIN}`]: {
    ip: '127.0.0.40', cname: 'tesuto-shoji.haishin-pro.test', role: 'メールマガジン配信の委託先「配信プロ」のサービス（他社の設備。名前の別名の登録が配信プロを指している）。会員のメールアドレスを預けている',
    ports: [443], cpes: [], tags: ['cloud'], vulns: [],
    web: { 443: { cert: 'localhost-ok', handle: () => html(page('配信プロ', '<h1>配信プロ（メール配信サービス）</h1><p>委託先の他社のサービスです。</p>'), GOOD_HEADERS) } },
  },

  // ---- 証明書の記録だけ残っている、もう使っていない名前 ------------------------
  [`old-shop.${DOMAIN}`]: { ip: null, role: '昔のネットショップ。サーバは廃止済み（名前解決できない）' },
};

module.exports = { DOMAIN, HOSTS };
