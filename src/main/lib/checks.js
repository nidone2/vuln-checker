'use strict';
// =====================================================================
// checks.js … 見つけた事実を「結果の項目」に変える部品
//
// 結果の項目（finding）は、すべて次の形にそろえます（画面はこれを表示するだけ）。
//   {
//     level: 'danger' | 'warn' | 'ok' | 'self',
//            今すぐ対応 / 要確認 / OK（確認済み）/ 自己申告
//     title: '証明書の有効期限',       … 項目名
//     what:  '有効期限が切れています',  … 何が見つかったか（OKなら確認できた事実）
//     why:   '…',                     … なぜ危ないか
//     todo:  '…',                     … 何をすればいいか
//     ask:   '…',                     … 保守業者にそのまま伝えられる依頼文
//     evidence: ['…'],                … 根拠（実際に見えた値）
//   }
//
// 決まり：OK は「ツールが事実として確認できたとき」だけ。推測や回答だけでは出さない。
//         「今すぐ対応」は、侵入に直結するもの（悪用済みの脆弱性・危ない入口の公開など）。
// =====================================================================

const DANGER = 'danger';
const WARN = 'warn';
const OK = 'ok';

function item(title, level, what, extra = {}) {
  return { title, level, what, why: '', todo: '', ask: '', term: '', evidence: [], links: [], ...extra };
}

function jpDate(iso) {
  const d = new Date(iso);
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}

const CERT_WARN_DAYS = 30;

// ---------------------------------------------------------------------
// 証明書（サイトの身分証明書）
// ---------------------------------------------------------------------
function certItems(where, tlsInfo, tlsError, isHttps) {
  const term = '（証明書＝サイトの身分証明書）';
  if (!isHttps) {
    return [item('通信の暗号化', WARN, '暗号化なし（http）の入口です。', {
      term: '（https＝通信を暗号化して盗み見を防ぐ方式）',
      why: 'ログインのID・パスワードが、途中で盗み見られるおそれがあります。',
      todo: 'ログイン画面は https だけで公開してください。',
      ask: `${where} を https だけで公開する設定にしてください（http は https へ転送）。`,
    })];
  }
  if (!tlsInfo) {
    return [item('証明書', WARN, `暗号化通信を始められず、証明書を確認できませんでした（${tlsError || '理由不明'}）。`, { term })];
  }
  const list = [];
  const now = Date.now();
  const to = new Date(tlsInfo.validTo).getTime();
  const daysLeft = Math.floor((to - now) / 86400000);
  const ev = [`有効期間：${jpDate(tlsInfo.validFrom)} 〜 ${jpDate(tlsInfo.validTo)}`, `発行者：${tlsInfo.issuer}`];

  if (to < now) {
    list.push(item('証明書の有効期限', WARN, `有効期限が切れています（${jpDate(tlsInfo.validTo)}）。`, {
      term, evidence: ev,
      why: '利用者が警告を無視することに慣れると、偽のログイン画面に気づけなくなります。また、手入れされていない機器のサインでもあります。',
      todo: '証明書を更新してください。',
      ask: `${where} の証明書の期限が切れています。更新をお願いします。`,
    }));
  } else if (daysLeft <= CERT_WARN_DAYS) {
    list.push(item('証明書の有効期限', WARN, `あと${daysLeft}日で期限が切れます。`, {
      term, evidence: ev, todo: '期限が切れる前に更新してください。', ask: `${where} の証明書をあと${daysLeft}日以内に更新してください。`,
    }));
  } else {
    list.push(item('証明書の有効期限', OK, `有効期限内です（あと${daysLeft}日）。`, { term, evidence: ev }));
  }

  if (tlsInfo.selfSigned || (!tlsInfo.authorized && !/CERT_HAS_EXPIRED|CERT_NOT_YET_VALID|ALTNAME|Hostname/i.test(tlsInfo.authorizationError))) {
    list.push(item('証明書の発行元', WARN, tlsInfo.selfSigned ? '自己署名の証明書です（第三者の保証がない）。' : `信頼できる発行元をたどれませんでした（${tlsInfo.authorizationError}）。`, {
      evidence: ev,
      why: '利用者が「この接続は安全ではありません」の警告を無視する習慣がつき、偽物の画面に気づけなくなります。',
      todo: '正式な認証局（証明書を発行する機関）の証明書に入れ替えてください。',
      ask: `${where} の証明書を、正式な認証局の証明書に入れ替えてください。`,
    }));
  } else {
    list.push(item('証明書の発行元', OK, '信頼された認証局が発行した証明書です。', { evidence: ev }));
  }

  if (tlsInfo.hostnameError) {
    list.push(item('証明書とホスト名の一致', WARN, '証明書の名前が、この機器の名前と一致しません。', {
      evidence: [`証明書に書かれた名前：${tlsInfo.san || tlsInfo.subject}`],
      todo: 'この機器の名前が入った証明書に入れ替えてください。',
      ask: `${where} の証明書を、${where.split(':')[0]} の入った証明書に入れ替えてください。`,
    }));
  } else {
    list.push(item('証明書とホスト名の一致', OK, '証明書はこの機器のものです。', { evidence: [`証明書に書かれた名前：${tlsInfo.san || tlsInfo.subject}`] }));
  }
  return list;
}

// ---------------------------------------------------------------------
// 古いTLS（暗号化の古い版）
// ---------------------------------------------------------------------
function oldTlsItems(where, results) {
  return results.map(({ version, result, detail }) => {
    const label = version === 'TLSv1' ? 'TLS 1.0' : 'TLS 1.1';
    const title = `古い暗号方式（${label}）`;
    const term = '（TLS 1.0 / 1.1＝弱点が知られた古い暗号化の版）';
    if (result === 'accepted') {
      return item(title, WARN, `${label} での接続を受け付けています。`, {
        term, evidence: [detail],
        why: '古い暗号方式を受け付ける機器は、ファームウェア（機器の中のソフト）も古いままのことが多いです。',
        todo: `機器の設定で ${label} を無効にしてください。設定できない古い機器なら、入れ替えを検討してください。`,
        ask: `${where} で ${label} を無効にしてください。`,
      });
    }
    if (result === 'rejected') return item(title, OK, `${label} での接続は断られました。`, { term, evidence: [detail] });
    return item(title, WARN, `${label} を受け付けるか確認できませんでした。`, { term, evidence: [detail] });
  });
}

// ---------------------------------------------------------------------
// 応答ヘッダからの情報の漏れ（ソフト名やバージョン）
// ---------------------------------------------------------------------
function exposureItems(where, headers) {
  const list = [];
  const found = [];
  if (headers.server && /\d/.test(headers.server)) found.push(`Server: ${headers.server}`);
  for (const h of ['x-powered-by', 'x-aspnet-version', 'x-aspnetmvc-version']) if (headers[h]) found.push(`${h}: ${headers[h]}`);
  if (found.length) {
    list.push(item('ソフトの種類・バージョンの表示', WARN, '使っているソフトの名前やバージョンが外から見えています。', {
      evidence: found,
      why: '攻撃者が「どの弱点を突けばよいか」を知る手がかりになります。表示されている版が古ければ、なおさら危険です。',
      todo: '表示を止める設定にし、表示されていたソフトが最新か確認してください。',
      ask: `${where} で、ソフト名・バージョンの表示（${found.map((f) => f.split(':')[0]).join('、')}）を止め、そのソフトが最新か確認してください。`,
    }));
  } else {
    list.push(item('ソフトの種類・バージョンの表示', OK, '応答ヘッダにバージョン番号は表示されていません。'));
  }
  return list;
}

// ---------------------------------------------------------------------
// セキュリティ関連ヘッダ（ネットショップのログイン画面用）
// ---------------------------------------------------------------------
function securityHeaderItems(where, headers, isHttps) {
  const list = [];
  const csp = headers['content-security-policy'] || '';
  const add = (title, present, value, term, todo) => {
    if (present) list.push(item(title, OK, '設定されています。', { term, evidence: value ? [value] : [] }));
    else list.push(item(title, WARN, '設定されていません。', { term, todo, ask: `${where} に ${title} を設定してください。` }));
  };
  if (isHttps) {
    add('HSTS', headers['strict-transport-security'], headers['strict-transport-security'] && `Strict-Transport-Security: ${headers['strict-transport-security']}`,
      '（必ず暗号化して使うよう、ブラウザに覚えさせる指示）', 'Strict-Transport-Security を有効にしてください（例：max-age=31536000）。');
  }
  add('CSP', csp, csp && `Content-Security-Policy: ${csp.slice(0, 160)}`,
    '（読み込んでよい部品の許可リスト。カード情報を盗む不正なスクリプトを防ぐ）', 'Content-Security-Policy を設定してください。制作会社・ECサービスの提供元に相談してください。');
  add('埋め込み防止', headers['x-frame-options'] || /frame-ancestors/i.test(csp), headers['x-frame-options'] && `X-Frame-Options: ${headers['x-frame-options']}`,
    '（他サイトの枠に埋め込ませない設定。透明なボタンを重ねるだましを防ぐ）', 'X-Frame-Options: DENY を設定してください。');
  add('X-Content-Type-Options', /nosniff/i.test(headers['x-content-type-options'] || ''), headers['x-content-type-options'] && `X-Content-Type-Options: ${headers['x-content-type-options']}`,
    '（ファイルの種類をブラウザに推測させない設定）', 'X-Content-Type-Options: nosniff を設定してください。');
  return list;
}

module.exports = { DANGER, WARN, OK, item, jpDate, certItems, oldTlsItems, exposureItems, securityHeaderItems };
