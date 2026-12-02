// =====================================================================
// plan.js … 「もしものときの手順書」（入られた日に使う紙）
//   - card()      … 結果画面のカード（最低限の3つ ＋ 手順書に書いてあるかの確認一覧）
//   - sheetHtml() … 印刷して書き込む「ひな形」を作る
//   根拠：警察庁「ランサムウェア被害防止対策」、IPA「5分でできる！情報セキュリティ自社診断」No.5・No.24
//   （文章はこのツールで書いたもの）
// =====================================================================

(function () {
  'use strict';
  const { h } = window.UI;

  // 手順書に書いてあるべきこと
  const GROUPS = [
    { title: '攻撃に気づいたら（最初にすること）', items: [
      { id: 'cut', text: '切り離し方：どのケーブルを抜き、どの無線を切れば、社内と外のつながりが切れるか' },
      { id: 'power', text: '電源は切らない（調べる手がかりが消えるため）と書いてある' },
      { id: 'who', text: '社内で最初に知らせる人と、仕事を止めるかを決める人（夜間・休日も）' },
      { id: 'tel', text: '外の連絡先：保守業者・インターネット回線の会社・警察・IPA' },
    ] },
    { title: '控え（バックアップ）', items: [
      { id: 'what', text: '何の控えがあるか（顧客・受注・会計・メール、VPN やルーターの設定など）' },
      { id: 'where', text: '控えの場所と取る回数。そのうち、ネットワークから切り離してあるのはどれか' },
      { id: 'need', text: '戻すのに必要なもの（管理者パスワード・ソフトの認証キー・代わりの機器）の保管場所' },
    ] },
    { title: '元に戻す', items: [
      { id: 'order', text: '戻す順番（止まるといちばん困るものから）' },
      { id: 'how', text: '戻し方の手順と、作業する人（業者に頼むなら、その連絡先）' },
      { id: 'fix', text: '戻す前に、入られた原因をふさぐ（修正版への更新・パスワードの変更）' },
      { id: 'drill', text: '最後に戻す練習をした日と、かかった時間' },
    ] },
    { title: 'お客さまなどへの対応', items: [
      { id: 'report', text: '個人情報が漏れたおそれがあるときの報告先（個人情報保護委員会など）と、お客さまへの知らせ方' },
    ] },
  ];
  const TOTAL = GROUPS.reduce((n, g) => n + g.items.length, 0);

  // 保守業者に任せる場合の確認文
  const VENDOR_ASK = `件名：サイバー攻撃を受けたときの備えについてのご確認のお願い

ご担当者様

弊社では、ランサムウェアなどのサイバー攻撃を受けた場合に備えて、復旧の手順書を作っています。
御社に保守をお願いしている範囲について、次の点を教えていただけますでしょうか。

1. どのデータ・設定の控え（バックアップ）を、どこに、どのくらいの頻度で取っていますか
2. ネットワークから切り離した控えはありますか
3. 元に戻すのに何日かかりますか。最後に戻す練習をしたのはいつですか
4. 戻し方の手順書をいただけますか
5. 攻撃に気づいたときの連絡先（夜間・休日を含む）と、御社に対応していただける作業の範囲を教えてください

お手数ですが、ご回答をお願いいたします。
よろしくお願いいたします。

（会社名・部署名・氏名）`;

  const NICONICO = 'https://www.itmedia.co.jp/news/spv/2406/14/news183.html';

  // checks … チェックを付けた項目の id（画面を描き直しても残るように、呼ぶ側が持つ）
  function card(checks) {
    const count = h('p', { class: 'plan-count' });
    const showCount = () => {
      count.textContent = checks.size === TOTAL
        ? `${TOTAL}項目すべてにチェックが付いています。年に1回は見直し、戻す練習をしてください。`
        : `${TOTAL}項目のうち ${checks.size}項目にチェック。付いていないものから書き足してください。`;
    };
    showCount();
    const item = (x) => {
      const box = h('input', { type: 'checkbox', checked: checks.has(x.id) });
      box.addEventListener('change', () => { if (box.checked) checks.add(x.id); else checks.delete(x.id); showCount(); });
      return h('label', { class: 'plan-item' }, box, h('span', {}, x.text));
    };
    const save = h('button', { type: 'button', class: 'btn' }, window.Api.isApp ? '手順書のひな形を保存（PDF）' : '手順書のひな形を保存（HTML）');
    save.addEventListener('click', () => window.Api.saveReport({ html: sheetHtml(), baseName: '脆弱性チェッカー_もしものときの手順書_ひな形', format: window.Api.isApp ? 'pdf' : 'html' }));

    return h('div', { class: 'card plan-card' },
      h('h2', {}, 'もしものときの手順書'),
      h('p', {}, 'ランサムウェア（会社のデータを人質にとる攻撃）などに入られた日に使う紙です。ただし、', h('b', {}, '手順書があるだけでは戻せません。'), '「控えが壊されずに残っている」「戻す先の機器がある」「戻し方を試してある」の3つがそろって、はじめて戻せます。'),
      h('p', { class: 'small muted' }, '実際にあった例：ニコニコ（ドワンゴ）では、予備の機器やバックアップを用意していても、データセンターのサーバーがまとめて使えなくなり、復旧に1か月以上かかる見通しが示されました。 ',
        h('a', { href: NICONICO, target: '_blank', rel: 'noopener noreferrer' }, '出典：ITmedia NEWS（2024年6月14日）')),
      h('div', { class: 'todo-box' }, h('b', {}, '何も用意がない場合は、まずこの3つ（自分たちでできます）'),
        h('ol', {},
          h('li', {}, '連絡先と「ネットワークからの切り離し方」を紙1枚に書いて、すぐ手に取れる場所に置く'),
          h('li', {}, 'なくなると仕事が止まるデータの控えを取り、その機器を外して（ネットワークから切り離して）保管する'),
          h('li', {}, 'その控えからファイルを1つ、元とは別の場所に戻して、開けることを確かめる'))),
      h('p', { class: 'small' }, h('b', {}, '保守業者に任せる場合も、'), '「何をどこまでやってくれるか」を確かめてください。下のボタンで確認文をコピーできます。'),
      h('h3', {}, 'あなたの会社の手順書に、これが書いてありますか？'),
      h('p', { class: 'muted small' }, '手順書がない場合は、この一覧がそのまま目次になります。チェックは自分の確認用で、上の件数には入りません。'),
      GROUPS.map((g) => [h('h4', {}, g.title), g.items.map(item)]),
      count,
      h('div', { class: 'actions left' }, save),
      window.UI.mailBox(VENDOR_ASK, '保守業者への確認メール', '確認メールをコピー', 'btn'));
  }

  // 印刷して書き込むひな形
  function sheetHtml() {
    const esc = window.Report.esc;
    const css = `
    body{font-family:"Yu Gothic UI","Meiryo","Hiragino Sans",sans-serif;color:#1d2733;margin:28px;line-height:1.6;font-size:12px}
    h1{font-size:19px;margin:0 0 6px} h2{font-size:14px;margin:16px 0 4px;border-bottom:2px solid #2f56e0}
    .warn{border:2px solid #c0392b;border-radius:6px;padding:6px 12px;margin:8px 0}
    .item{page-break-inside:avoid;margin:6px 0} .item b{display:block}
    .line{border-bottom:1px dotted #8a96a5;height:22px}
    table{border-collapse:collapse;width:100%;margin-top:6px} td,th{border:1px solid #aab4c0;padding:5px 8px;text-align:left;height:24px}
    th{width:34%;background:#f2f5f9;font-weight:normal} .foot{margin-top:14px;color:#5b6775;font-size:10.5px}`;
    const contacts = ['社内の責任者（夜間・休日の連絡先）', '保守業者', 'インターネット回線の会社', '警察署・サイバー犯罪相談窓口', 'IPA サイバーセキュリティ相談窓口（メール）', '個人情報保護委員会（または業種ごとの報告先）'];
    return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>もしものときの手順書</title><style>${css}</style></head><body>
<h1>もしものときの手順書</h1>
<div>会社名：＿＿＿＿＿＿＿＿＿＿　作った日：＿＿＿＿＿＿　次に見直す日：＿＿＿＿＿＿</div>
<div class="warn"><b>攻撃に気づいたら</b><br>① 感染したと思う機器の LAN ケーブルを抜き、無線を切る　② 電源は切らない　③ 下の連絡先に知らせる</div>
<h2>連絡先</h2>
<table>${contacts.map((c) => `<tr><th>${esc(c)}</th><td></td></tr>`).join('')}</table>
${GROUPS.map((g) => `<h2>${esc(g.title)}</h2>${g.items.filter((x) => x.id !== 'power').map((x) => `<div class="item"><b>□ ${esc(x.text)}</b><div class="line"></div><div class="line"></div></div>`).join('')}`).join('')}
<div class="foot">この紙は印刷して保管してください（攻撃を受けるとパソコンが使えないことがあります）。<br>
警察庁 サイバー事案に関する相談窓口：https://www.npa.go.jp/bureau/cyber/soudan.html<br>
IPA 相談窓口：https://www.ipa.go.jp/security/support/soudan.html<br>
個人情報保護委員会 漏えい等の対応：https://www.ppc.go.jp/personalinfo/legal/leakAction/<br>
作成：脆弱性チェッカー（無料の点検ツール）</div>
</body></html>`;
  }

  window.Plan = { card, sheetHtml, GROUPS };
})();
