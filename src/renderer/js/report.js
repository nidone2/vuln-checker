// =====================================================================
// report.js … 保守業者や上司に渡せる「報告書」（1つのHTMLファイル）を作る
//   アプリでは PDF にして保存します。外部の部品は読み込まない、単独で開けるファイルです。
// =====================================================================

(function () {
  'use strict';

  // HTML の特別な文字を、ただの文字に変える（診断先から来た文字で表示が壊れないように）
  function esc(s) {
    return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  const LABEL = { danger: '今すぐ対応', warn: '要確認', self: '自己申告', ok: 'OK（確認済み）' };

  const CSS = `
  body{font-family:"Yu Gothic UI","Meiryo","Hiragino Sans",sans-serif;color:#1d2733;margin:32px;line-height:1.7;font-size:12.5px}
  h1{font-size:22px;margin:0 0 4px} h2{font-size:16px;margin:22px 0 8px;border-bottom:2px solid #2f56e0;padding-bottom:3px}
  .meta{color:#5b6775;font-size:12px}
  .sum{display:flex;gap:10px;margin:14px 0}
  .box{flex:1;border-radius:8px;padding:8px 12px;text-align:center}
  .box b{display:block;font-size:26px}
  .danger{background:#fdecea;color:#a3221a}.warn{background:#fff5d6;color:#7a5800}.ok{background:#e6f5ec;color:#16653f}.self{background:#e8f0fb;color:#1c5fb8}
  .f{border:1px solid #d9dee5;border-left-width:6px;border-radius:6px;padding:8px 12px;margin:8px 0;page-break-inside:avoid}
  .f.l-danger{border-left-color:#c0392b}.f.l-warn{border-left-color:#d9a400}.f.l-ok{border-left-color:#1e8a52}.f.l-self{border-left-color:#1c5fb8}
  .f h3{font-size:13.5px;margin:0 0 2px}.tag{font-size:11px;font-weight:bold;padding:1px 7px;border-radius:99px;margin-right:6px}
  .where{color:#5b6775;font-size:11px}
  .f p{margin:3px 0}.k{font-weight:bold;color:#2f56e0}
  ol.asks li{margin:4px 0}
  .ev{color:#5b6775;font-size:11px;margin:2px 0 0 1em;padding:0}
  table{border-collapse:collapse;width:100%;font-size:11.5px} th,td{border:1px solid #d9dee5;padding:5px 9px;text-align:left;vertical-align:top}
  th{background:#f4f6fa;width:34%} tr{page-break-inside:avoid} thead{display:table-header-group}
  .note{border:1px solid #f0d98a;background:#fff8e7;border-radius:6px;padding:8px 12px;margin:10px 0;page-break-inside:avoid}
  h2{page-break-after:avoid}
  .foot{page-break-inside:avoid;margin-top:24px;color:#5b6775;font-size:11px;border-top:1px solid #d9dee5;padding-top:8px}
  `;

  function findingHtml(e) {
    const f = e.finding;
    return `<div class="f l-${f.level}">
      <h3><span class="tag ${f.level}">${LABEL[f.level]}</span>${esc(f.title)} <span class="where">${esc(e.where || '')}</span></h3>
      <p>${esc(f.what)}</p>
      ${f.state ? `<p><span class="k">どういう状態？</span> ${esc(f.state)}</p>` : ''}
      ${f.normal ? `<p><span class="k">普通はどう？</span> ${esc(f.normalLabel)}。${esc(f.normal)}</p>` : ''}
      ${f.why ? `<p><span class="k">なぜ危ない？</span> ${esc(f.why)}</p>` : ''}
      ${f.todo ? `<p><span class="k">すること</span> ${esc(f.todo)}</p>` : ''}
      ${f.note ? `<p><span class="k">確認</span> ${esc(f.note)}</p>` : ''}
      ${f.evidence && f.evidence.length ? `<ul class="ev">${f.evidence.slice(0, 8).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    </div>`;
  }

  // OK の項目は、同じ確認ごとに1行にまとめる（問題のある項目を読みやすくするため）
  function okTable(list) {
    const rows = new Map(); // 確認したこと → 機器の名前
    for (const e of list) {
      const title = e.finding.title.replace(/（\d+番）$/, '');
      const port = (/（(\d+番)）$/.exec(e.finding.title) || [])[1];
      if (!rows.has(title)) rows.set(title, new Set());
      rows.get(title).add(`${e.where || ''}${port ? `（${port}）` : ''}`);
    }
    return `<h2>問題が見つからなかった確認（${list.length}件）</h2>
<p class="meta">このツールで確認できた範囲の結果です。「危ない入口の公開」は公開データの記録によるもので、1〜2週間ほど前の状態のことがあります。</p>
<table><thead><tr><th>確認したこと</th><td><b>問題が見つからなかった機器</b></td></tr></thead><tbody>
${[...rows].map(([title, where]) => `<tr><th>${esc(title)}</th><td>${esc([...where].join('、'))}</td></tr>`).join('\n')}
</tbody></table>`;
  }

  // build … 報告書のHTMLを作る
  //   { title, checkedAt, targets: [文字], entries: [{finding, where}], asks: [文字], notSelected / shopsNotChecked: [{name, text}], vulndb }
  function build({ title, checkedAt, targets, entries, asks, notSelected, shopsNotChecked, vulndb }) {
    const c = { danger: 0, warn: 0, ok: 0, self: 0 };
    for (const e of entries) c[e.finding.level]++;
    const order = { danger: 0, warn: 1, self: 2, ok: 3 };
    const sorted = entries.filter((e) => e.finding.level !== 'ok')
      .sort((a, b) => order[a.finding.level] - order[b.finding.level] || (a.finding.priority || 5) - (b.finding.priority || 5));
    const okList = entries.filter((e) => e.finding.level === 'ok');
    const msg = c.danger ? `今すぐ対応が ${c.danger}件 あります。` : c.warn ? `今すぐ対応はありません。要確認が ${c.warn}件 あります。` : '確認した範囲では、問題は見つかりませんでした。';
    const d = new Date(checkedAt);
    return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}</style></head><body>
<h1>${esc(title)}</h1>
<div class="meta">診断日時：${d.toLocaleString('ja-JP')}　作成：脆弱性チェッカー（無料の点検ツール）</div>
<div class="meta">対象：${esc((targets || []).join('、'))}</div>
<div class="sum">
  <div class="box danger"><b>${c.danger}</b>今すぐ対応</div>
  <div class="box warn"><b>${c.warn}</b>要確認</div>
  <div class="box ok"><b>${c.ok}</b>OK（確認済み）</div>
  ${c.self ? `<div class="box self"><b>${c.self}</b>自己申告</div>` : ''}
</div>
<p><b>${esc(msg)}</b></p>
${asks && asks.length ? `<h2>保守業者への依頼（そのまま使えます）</h2><ol class="asks">${asks.map((a) => `<li>${esc(a.replace(/^\d+\.\s*/, ''))}</li>`).join('')}</ol>` : ''}
${notSelected && notSelected.length ? `<div class="note"><b>診断していない機器にも、確かめてほしいものがあります（上の件数には入っていません）</b>
<p>公開データの記録では、次の入口にもインターネットからつながります。自社のものなら選び直して診断し、他社が管理しているものならその会社に確認してください。</p>
<ul>${notSelected.map((x) => `<li><b>${esc(x.name)}</b>：${esc(x.text)}</li>`).join('')}</ul></div>` : ''}
${shopsNotChecked && shopsNotChecked.length ? `<div class="note"><b>まだ確認していないネットショップがあります</b>
<ul>${shopsNotChecked.map((x) => `<li><b>${esc(x.name)}</b>：${esc(x.text)}</li>`).join('')}</ul></div>` : ''}
${sorted.length ? `<h2>見つかったことと、すること（回答だけの項目を含む）</h2>
${sorted.map(findingHtml).join('\n')}` : ''}
${okList.length ? okTable(okList) : ''}
<div class="foot">
  この報告書は、入力されたドメイン・アドレス・回答の範囲だけの結果です。照合したのは公表済みで実際に悪用された脆弱性（CISA KEV ${vulndb && vulndb.kevCount ? `${vulndb.kevCount}件、${esc((vulndb.builtAt || '').slice(0, 10))} 時点` : ''}）で、未公表の脆弱性は含みません。
  外からつながる入口の情報は、公開データ（Shodan InternetDB）の記録に基づきます。この報告書は、安全を保証するものではありません。<br>
  社内の対策は IPA「5分でできる！情報セキュリティ自社診断」（https://www.ipa.go.jp/security/guide/sme/about.html）で確かめられます。
  <br>
  不正アクセスが疑われるとき：機器をネットワークから切り離し（電源は切らない）、保守業者と警察（https://www.npa.go.jp/bureau/cyber/soudan.html）へ。
  助言は IPA 相談窓口（https://www.ipa.go.jp/security/support/soudan.html。調査や復旧の作業はしません）。
</div>
</body></html>`;
  }

  window.Report = { build, esc };
})();
