'use strict';
// =====================================================================
// store-scan.js … ネットショップのログイン画面を確認する（機器の診断の一部）
//
//   通信：ログイン画面を GET で見るだけ（転送を含め最大2回）。機器の診断と同じ上限の中で行う
//   証明書とソフト名の表示は、機器の診断（entrance-scan.js）で確認する
//   ログインはしません。フォームへの入力・送信もしません。
//   外から分からない対策（IPごとの制限・多要素認証など）は、画面の質問で答えてもらいます。
// =====================================================================

const { fetchPage } = require('./net-probe');
const { WARN, OK, item, securityHeaderItems } = require('./checks');
const { loadRules, pageContext, matchAll, extractTitle } = require('./signals');

// ページの中からログインフォーム（パスワード欄）を探す
function findLoginForm(body) {
  const passwordFields = (body.match(/<input\b[^>]*type\s*=\s*["']?password/gi) || []).length;
  const actions = [];
  const re = /<form\b[^>]*\baction\s*=\s*["']([^"']*)["']/gi;
  let m;
  while ((m = re.exec(body)) && actions.length < 10) actions.push(m[1]);
  return { found: passwordFields > 0, passwordFields, actions };
}

// URL を読み取る（入力ミスは画面にそのまま出す）
function parseUrl(input) {
  let s = String(input || '').trim();
  if (!s) throw Object.assign(new Error('ログイン画面のURLを入力してください。'), { userFacing: true });
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = `https://${s}`;
  let u;
  try { u = new URL(s); } catch { throw Object.assign(new Error('URLの形が正しくありません。例：https://shop.example.co.jp/login'), { userFacing: true }); }
  if (!/^https?:$/.test(u.protocol)) throw Object.assign(new Error('https:// か http:// で始まるURLにしてください。'), { userFacing: true });
  if (u.username || u.password) throw Object.assign(new Error('URLにIDやパスワードを含めないでください。'), { userFacing: true });
  u.hash = '';
  const protocol = u.protocol.slice(0, -1);
  return { url: u.href, protocol, host: u.hostname.replace(/^\[|\]$/g, '').toLowerCase(), port: Number(u.port) || (protocol === 'https' ? 443 : 80) };
}

// target … parseUrl の結果、budget … その機器の診断と共通の通信回数の枠
async function shopFindings(target, ip, budget) {
  const where = target.host;
  const title = 'ネットショップのログイン画面';
  const again = {
    todo: 'お客さんがログインする画面をブラウザで開き、上の欄に出ているアドレスを入れて、もう一度診断してください。',
  };
  let page;
  try {
    page = await fetchPage(target, ip, budget, 2);
  } catch (err) {
    const reason = err.name === 'BudgetError' ? '通信回数の上限に達しました' : err.code || err.message;
    return { page: null, findings: [item(title, WARN, `確認できませんでした（${reason}）。CAPTCHA などの守りも未確認です。`, again)] };
  }
  const evidence = [`見たページ：${page.visits.map((v) => `${v.url}（${v.status}）`).join(' → ')}`];
  if (page.status < 200 || page.status >= 300) {
    return { page, findings: [item(title, WARN, `確認できませんでした（${page.notFollowed || `HTTP ${page.status}`}）。CAPTCHA などの守りも未確認です。`, { ...again, evidence })] };
  }

  const isHttps = page.visits[page.visits.length - 1].url.startsWith('https://');
  const findings = securityHeaderItems(where, page.headers, isHttps);
  const loginForm = findLoginForm(page.body);
  const ctx = pageContext(page);
  const rules = loadRules('store-signals.json');

  const captchaNames = rules.captcha.filter((c) => matchAll(ctx, c.signals).length > 0).map((c) => c.name);
  const capTerm = '（CAPTCHA＝「私はロボットではありません」などで人間かを確かめる仕組み）';
  if (captchaNames.length) {
    findings.push(item('CAPTCHA', OK, `ログイン画面に ${captchaNames.join('、')} の部品があります（ログインは試さないため、毎回表示されるかまでは確認していません）。`, { term: capTerm }));
  } else if (loginForm.found) {
    findings.push(item('CAPTCHA', WARN, 'ログイン画面に CAPTCHA の部品は見つかりませんでした。失敗が続いたときだけ出す設定もあるため、外からは断定できません。', {
      term: capTerm,
      why: 'CAPTCHA がないと、プログラムで大量のID・パスワードを試すリスト型攻撃を止めにくくなります。',
      todo: 'ログイン画面に CAPTCHA（またはボット対策）が設定されているか確認してください。',
      ask: `${where} のログイン画面に、CAPTCHA かボット対策が入っているか確認し、なければ設定をお願いします。`,
    }));
  }

  const wafNames = rules.wafCdn.filter((w) => matchAll(ctx, w.signals).length > 0).map((w) => w.name);
  const wafTerm = '（WAF＝不正なアクセスを止める門番。CDN＝配信の中継サービスで、WAFを兼ねることが多い）';
  if (wafNames.length) {
    findings.push(item('WAF・CDN', OK, `${wafNames.join('、')} を経由しています（ルールの中身までは確認していません）。`, { term: wafTerm }));
  } else {
    findings.push(item('WAF・CDN', WARN, 'よく使われる WAF・CDN の特徴は見つかりませんでした（特徴を出さない製品もあります）。', {
      term: wafTerm, todo: 'WAF（または WAF 機能のある CDN）を使っているか確認してください。',
      ask: `${where} で WAF を使っているか確認してください。`,
    }));
  }

  if (loginForm.found) {
    const insecure = loginForm.actions.filter((a) => /^http:\/\//i.test(a));
    if (insecure.length || !isHttps) {
      findings.push(item('ログイン情報の送り先', WARN, 'ID・パスワードが暗号化されずに送られる設定です。', {
        evidence: insecure, why: 'お客さんの ID とパスワードを、途中で盗み見られるおそれがあります。',
        todo: 'ログインフォームの送り先を https にしてください。', ask: `${where} のログインフォームの送信先を https にしてください。`,
      }));
    } else {
      findings.push(item('ログイン情報の送り先', OK, 'ログインフォームの送り先は暗号化（https）されています。'));
    }
  } else {
    findings.push(item(title, WARN, `入力されたページに、パスワードの入力欄が見つかりませんでした。${captchaNames.length ? '' : 'CAPTCHA の有無と、'}ログイン情報が暗号化して送られるかどうかを確認できませんでした。`, {
      ...again, evidence, note: 'あとから画面に表示される入力欄は、正しいログイン画面でも見つけられないことがあります。',
    }));
  }

  return { page: { ...page, title: extractTitle(page.body) }, findings };
}

module.exports = { shopFindings, parseUrl };
