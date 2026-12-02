'use strict';
// =====================================================================
// signals.js … 「ページのここに、この文字があるか」を調べる共通部品
//   rules/*.json に書かれた signals（特徴）を、取得したページに当てはめます。
// =====================================================================

const fs = require('node:fs');
const path = require('node:path');

// rules フォルダのJSONを読む（毎回読み直すので、編集すれば再起動なしで反映される）
function loadRules(fileName) {
  const file = path.join(__dirname, '..', '..', '..', 'rules', fileName);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

// ページから <title>（題名）を取り出す
function extractTitle(body) {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(body || '');
  return m ? m[1].replace(/\s+/g, ' ').trim() : '';
}

// 取得したページを、特徴を探しやすい形にまとめる
function pageContext(page) {
  return {
    url: (page.visits || []).map((v) => v.url).join('\n'),
    body: page.body || '',
    title: extractTitle(page.body),
    cookie: (page.setCookies || []).join('\n'),
    headers: page.headers || {},
  };
}

// where（どこを見るか）に応じた文字列を返す
function textOf(ctx, where) {
  if (where.startsWith('header:')) return String(ctx.headers[where.slice(7).toLowerCase()] || '');
  return String(ctx[where] || '');
}

// 特徴1つが当たったら、見つかった文字（根拠）を返す。外れたら null
function matchSignal(ctx, signal) {
  const text = textOf(ctx, signal.where);
  if (!text) return null;
  if (signal.contains) {
    const i = text.toLowerCase().indexOf(String(signal.contains).toLowerCase());
    return i >= 0 ? text.substr(i, signal.contains.length) : null;
  }
  if (signal.regex) {
    let re;
    try {
      re = new RegExp(signal.regex, 'i');
    } catch {
      return null; // JSONの書き間違いで止まらないようにする
    }
    const m = re.exec(text);
    return m ? (m[1] || m[0]).slice(0, 120) : null;
  }
  return null;
}

// 特徴の一覧のうち、当たったものだけを返す
function matchAll(ctx, signals) {
  const hits = [];
  for (const s of signals || []) {
    const found = matchSignal(ctx, s);
    if (found !== null) hits.push({ ...s, found });
  }
  return hits;
}

module.exports = { loadRules, extractTitle, pageContext, matchSignal, matchAll };
