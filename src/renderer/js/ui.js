// =====================================================================
// ui.js … 画面の部品（全画面で共通）
//   - h()             … HTML要素を作る小さな関数（文字は必ず「ただの文字」として入れる）
//   - LEVEL           … 今すぐ対応 / 要確認 / OK / 自己申告 の表示名と色
//   - summaryBar()    … 件数の見出し（「全体として安全です」とは決して書かない）
//   - findingCard()   … 1つの結果の表示（何が見つかったか・なぜ危ないか・何をすればいいか）
// =====================================================================

(function () {
  'use strict';

  // h('p', { class: 'x' }, '文字') → <p class="x">文字</p>
  //   診断先から来た文字にHTMLが混ざっていても、ただの文字として表示され悪さをしない
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === false || v === null || v === undefined) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, String(v));
    }
    for (const c of children.flat(Infinity)) {
      if (c === null || c === undefined || c === false) continue;
      el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return el;
  }

  const LEVEL = {
    danger: { label: '今すぐ対応', short: '危険', order: 0 },
    warn: { label: '要確認', short: '要確認', order: 1 },
    self: { label: '自己申告', short: '申告', order: 2 },
    ok: { label: 'OK（確認済み）', short: 'OK', order: 3 },
  };

  function count(findings) {
    const c = { danger: 0, warn: 0, ok: 0, self: 0 };
    for (const f of findings) c[f.level] = (c[f.level] || 0) + 1;
    return c;
  }

  // 件数の見出し
  function summaryBar(findings, { title } = {}) {
    const c = count(findings);
    let message;
    if (c.danger) message = `今すぐ対応が ${c.danger}件 あります。赤い項目から順に対応してください。`;
    else if (c.warn) message = `今すぐ対応はありません。要確認が ${c.warn}件 あります。`;
    else if (c.ok) message = '確認した範囲では、問題は見つかりませんでした。';
    else message = '確認できた項目はまだありません。';
    const box = (level, n) => h('div', { class: `sum-box sum-${level}` }, h('span', { class: 'sum-num' }, n), h('span', { class: 'sum-label' }, LEVEL[level].label));
    return h('div', { class: `summary ${c.danger ? 'is-danger' : c.warn ? 'is-warn' : 'is-ok'}` },
      title ? h('div', { class: 'summary-title' }, title) : null,
      h('div', { class: 'sum-boxes' }, box('danger', c.danger), box('warn', c.warn), box('ok', c.ok), c.self ? box('self', c.self) : null),
      h('p', { class: 'summary-msg' }, message));
  }

  function badge(level) {
    return h('span', { class: `badge badge-${level}` }, LEVEL[level].label);
  }

  // クリップボードにコピーする（ボタンの文字を一瞬「コピーしました」にする）
  async function copyText(text, button) {
    try {
      await navigator.clipboard.writeText(text);
      if (button) {
        const old = button.textContent;
        button.textContent = 'コピーしました';
        setTimeout(() => { button.textContent = old; }, 1500);
      }
    } catch {
      window.prompt('コピーしてください', text);
    }
  }

  // ---------------------------------------------------------------------
  // requestMail … 保守業者・制作会社などに、そのまま送れるメールの文を作る
  //   items: [{ finding, where }]（finding.host・finding.ip があれば対象として書く）
  // ---------------------------------------------------------------------
  function requestMail(items) {
    const first = (s) => { const t = String(s || '').split('。')[0]; return t ? `${t}。` : ''; };
    const askOf = (f) => String(f.ask || f.todo || '').replace(/^【[^】]*】/, '');
    const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // お願いの文から機器の名前（と :443 のような番号）を抜く → 機器が違っても同じ依頼なら同じ文になる
    const generic = (f) => (f.host ? askOf(f).replace(new RegExp(`${esc(f.host)}(:\\d+)? ?`, 'g'), '（対象）') : askOf(f));
    // 同じ依頼（同じ項目で、お願いすることも同じ）は、機器の名前を並べて1件にまとめる
    const groups = [];
    for (const { finding: f, where } of items) {
      const key = `${f.title}|${generic(f)}`;
      let g = groups.find((x) => x.key === key);
      if (!g) { g = { key, f, targets: [] }; groups.push(g); }
      const target = f.host ? `${f.host}（IPアドレス ${f.ip}）` : where && where !== '質問' ? where : '';
      if (target && !g.targets.includes(target)) g.targets.push(target);
      if (f.level === 'danger') g.f = { ...g.f, level: 'danger' };
    }
    groups.sort((a, b) => (b.f.level === 'danger') - (a.f.level === 'danger')); // 至急のものを先に
    // まとめた件は「各機器」と書く（1台目の名前のままにしない）
    const askText = (g) => (g.targets.length > 1 ? generic(g.f).replace(/（対象）/g, '各機器') : askOf(g.f));
    const mark = (g) => (g.f.level === 'danger' ? '【至急】' : '');
    // 一覧には、お願いの文のうち「〜してください」「〜お願いします」「〜ですか？」の文を1つだけ載せる
    //   その文だけでは何の話か分からないとき（「更新をお願いします。」など）は、直前の短い文も付ける
    const requestSentence = (s) => {
      const parts = (String(s).match(/[^。？]+[。？]?/g) || []).map((p) => p.trim());
      const i = parts.findIndex((p) => /ください|お願い|ですか/.test(p));
      if (i < 0) return parts[0] || '';
      return i > 0 && parts[i - 1].length <= 60 ? `${parts[i - 1]}${parts[i]}` : parts[i];
    };
    const short = (g) => {
      const names = g.targets.map((t) => t.replace(/（IPアドレス[^）]*）$/, ''));
      const who = names.length > 2 ? `${names.slice(0, 2).join('、')} ほか${names.length - 2}台` : names.join('、');
      // 行の先頭に機器の名前があるので、文の中の名前は「この機器」に言いかえる
      let text = requestSentence(askText(g)) || g.f.title;
      if (g.targets.length === 1 && g.f.host) {
        text = text.replace(new RegExp(`${esc(g.f.host)}:(\\d+) ?`, 'g'), 'この機器の$1番').replace(new RegExp(`${esc(g.f.host)} ?`, 'g'), 'この機器');
      }
      return `${mark(g)}${who ? `${who}：` : ''}${text}`;
    };
    const detail = (g, i) => {
      // まとめた件は、1台目の機器の名前が入った説明を使わない（項目の名前で分かる）
      const what = g.f.mailWhat || g.f.what;
      const hostSpecific = g.targets.length > 1 && g.targets.some((t) => what.includes(t.split('（')[0]));
      return [
        `${groups.length > 1 ? `${i + 1}. ` : ''}${mark(g)}${g.f.title}`,
        g.targets.length ? `・対象：${g.targets.join('、')}` : null,
        hostSpecific ? null : `・見つかったこと：${what}`,
        `・お願いしたいこと：${askText(g)}`,
        g.f.why ? `・理由：${first(g.f.why)}` : null,
      ].filter(Boolean).join('\n');
    };
    const subject = groups.length === 1
      ? `社内の点検で見つかった点の対応のお願い（${groups[0].f.title}）`
      : `社内の点検で見つかった点（${groups.length}件）の確認と対応のお願い`;
    // 2件以上なら、最初に1件1行の一覧を置き、くわしい説明はその下にまとめる
    const body = groups.length === 1
      ? [detail(groups[0], 0), '']
      : [
        `■ お願いしたいことの一覧（【至急】のものから対応をお願いします）`,
        ...groups.map((g, i) => `${i + 1}. ${short(g)}`),
        '',
        '■ 詳しい説明',
        '',
        ...groups.flatMap((g, i) => [detail(g, i), '']),
      ];
    return [
      `件名：${subject}`,
      '',
      'ご担当者様',
      '',
      '弊社で「脆弱性チェッカー」という無料のソフト（会社のシステムの脆弱性を、インターネット側から点検するもの）を使い、社内のシステムを点検しました。',
      `その結果、次の点が見つかりました。お手数ですが、ご確認と対応をお願いできますでしょうか。`,
      '',
      ...body,
      '対応できるかどうかと、対応の予定日を教えていただけますと助かります。',
      'また、費用がかかる場合は、事前にお見積もりをお願いいたします。',
      '内容に分からない点があれば、お知らせください。',
      '',
      'よろしくお願いいたします。',
      '',
      '（会社名・部署名・氏名）',
    ].join('\n');
  }

  // メールの文をコピーするボタンと、中身の下見
  function mailBox(text, label = '保守業者へのメールの文', btnLabel = 'メールの文をコピー', btnClass = 'btn-small') {
    const btn = h('button', { type: 'button', class: btnClass }, btnLabel);
    btn.addEventListener('click', () => copyText(text, btn));
    return h('div', { class: 'finding-row ask' }, h('span', { class: 'row-label' }, label),
      h('div', {}, h('p', { class: 'small' }, 'コピーして、そのままメールに貼り付けて送れます。最後の「会社名・部署名・氏名」だけ書き換えてください。'),
        h('details', { class: 'mail-preview' }, h('summary', {}, 'コピーされる文を見る'), h('pre', {}, text))), btn);
  }

  // 1つの結果のカード
  function findingCard(f, { where } = {}) {
    const safeLinks = (f.links || []).filter((l) => /^https:\/\//i.test(l.url));
    return h('article', { class: `finding finding-${f.level}` },
      h('div', { class: 'finding-head' }, badge(f.level), h('h4', { class: 'finding-title' }, f.title), where ? h('span', { class: 'where' }, where) : null),
      h('p', { class: 'finding-what' }, f.what, f.term ? h('span', { class: 'term' }, ` ${f.term}`) : null),
      f.state ? h('div', { class: 'finding-row' }, h('span', { class: 'row-label' }, 'どういう状態？'), h('p', {}, f.state)) : null,
      f.normal ? h('div', { class: 'finding-row' }, h('span', { class: 'row-label' }, '普通はどう？'), h('p', {}, h('span', { class: 'normal-label' }, f.normalLabel), ' ', f.normal)) : null,
      f.why ? h('div', { class: 'finding-row' }, h('span', { class: 'row-label' }, 'なぜ危ない？'), h('p', {}, f.why)) : null,
      f.todo ? h('div', { class: 'finding-row todo' }, h('span', { class: 'row-label' }, 'すること'), h('p', {}, f.todo)) : null,
      f.steps && f.steps.length ? h('details', { class: 'steps' }, h('summary', {}, '調べ方・直し方の手順を見る'),
        h('p', { class: 'small' }, h('b', {}, '自信がないときは、自分で設定を変えずに、下のメールの文を保守業者に送ってください。')),
        h('ol', {}, f.steps.map((s) => h('li', {}, s)))) : null,
      f.note ? h('div', { class: 'finding-row note' }, h('span', { class: 'row-label' }, '確認'), h('p', {}, f.note)) : null,
      f.ask ? mailBox(requestMail([{ finding: f, where }])) : null,
      safeLinks.length ? h('p', { class: 'links' }, safeLinks.map((l) => h('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer' }, l.label))) : null,
      f.evidence && f.evidence.length ? h('details', { class: 'evidence' }, h('summary', {}, '根拠（実際に見えたもの）'), h('ul', {}, f.evidence.map((e) => h('li', {}, e)))) : null);
  }

  // 「今すぐ対応」「要確認」「OK」ごとに分けて並べる
  function findingGroups(entries, { okCollapsed = true } = {}) {
    // entries: [{ finding, where }]
    const by = { danger: [], warn: [], self: [], ok: [] };
    for (const e of entries) by[e.finding.level].push(e);
    // 同じ色の中では、大事なもの（priority の数字が小さいもの）を上に
    for (const list of Object.values(by)) list.sort((a, b) => (a.finding.priority || 5) - (b.finding.priority || 5));
    const section = (level, intro, collapsed) => {
      if (!by[level].length) return null;
      const list = h('div', { class: 'finding-list' }, by[level].map((e) => findingCard(e.finding, { where: e.where })));
      const head = h('h3', { class: `group-title group-${level}` }, `${LEVEL[level].label}（${by[level].length}件）`);
      if (collapsed) return h('details', { class: 'group' }, h('summary', {}, head), intro ? h('p', { class: 'muted' }, intro) : null, list);
      return h('section', { class: 'group' }, head, intro ? h('p', { class: 'muted' }, intro) : null, list);
    };
    return h('div', { class: 'groups' },
      section('danger', '侵入に直結するおそれがあるものです。上から順に対応してください。', false),
      section('warn', '問題の可能性があるもの、またはこのツールでは確認しきれなかったものです。', false),
      section('self', '質問に「している」と答えた項目です。回答のため、確認済み（OK）には数えていません。', true),
      section('ok', 'ツールが事実として確認できたものです。', okCollapsed));
  }

  // IPA（情報処理推進機構。国の機関）の無料の資料と相談窓口
  const IPA = {
    guide: 'https://www.ipa.go.jp/security/guide/sme/about.html',
    soudan: 'https://www.ipa.go.jp/security/support/soudan.html',
  };
  const outLink = (url, text) => h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, text);

  const POLICE = 'https://www.npa.go.jp/bureau/cyber/soudan.html';
  const PPC = 'https://www.ppc.go.jp/personalinfo/legal/leakAction/';

  function helpCard() {
    const row = (who, what, url, link) => h('tr', {}, h('th', {}, who), h('td', {}, what, url ? [' ', outLink(url, link)] : null));
    return h('div', { class: 'card help-card' },
      h('h2', {}, '不正アクセスかも、と思ったら'),
      h('p', { class: 'help-first' }, h('b', {}, 'まず、あやしい機器の LAN ケーブルを抜き、無線を切ります。電源は切らないでください'), '（調べる手がかりが消えるためです）。そのうえで連絡します。'),
      h('table', { class: 'plain' }, h('tbody', {},
        row('保守業者・専門業者', '調べる作業と、直して元に戻す作業を頼みます。'),
        row('警察', '最寄りの警察署か、サイバー犯罪相談窓口に通報・相談します。', POLICE, '警察庁の窓口案内'),
        row('IPA（国の機関）', 'メールで相談でき、応急処置の助言や専門業者の紹介を受けられます。調査や復旧の作業はしてくれません。', IPA.soudan, 'IPA の相談窓口'),
        row('個人情報保護委員会', '個人情報が漏れた（おそれがある）ときは、報告が義務になる場合があります。まず速やかに報告します（業種によって報告先が違います）。', PPC, '漏えい等の報告'))),
      h('h3', {}, '社内の対策もまとめて確かめたいとき'),
      h('p', {}, 'このツールが確かめるのは、外から入られる弱点が中心です。ウイルス対策・メールの扱い・書類の管理・社員教育などは、IPA の無料の「5分でできる！情報セキュリティ自社診断」（全25問）で確かめられます。 ', outLink(IPA.guide, 'IPA の自社診断のページ')));
  }

  // 質問に添える「調べ方」
  function howtoBox(q) {
    if (!(q.howto && q.howto.length) && !q.found) return null;
    const box = h('details', { class: 'q-howto', open: !!q.howtoOpen },
      h('summary', {}, '調べ方（分からないときは、ここを開く）'),
      q.found ? h('div', { class: 'q-found' }, h('b', {}, q.found.title), q.found.list.length ? h('ul', {}, q.found.list.map((x) => h('li', {}, x))) : null) : null,
      q.howto && q.howto.length ? h('ol', {}, q.howto.map((x) => h('li', {}, x))) : null);
    if (q.onHowtoToggle) box.addEventListener('toggle', () => q.onHowtoToggle(box.open));
    return box;
  }

  // 質問1つ分のカード（している／一部だけ／していない／わからない、なぜ大事か、実際にあった例と出典）
  //   q: { id, title, q, why, ipa?: [IPA自社診断の項目番号], example?: { text, date, url, source } }
  function questionCard(q, answer, onAnswer) {
    const opt = (value, label) => h('label', { class: `choice choice-${value}` },
      h('input', { type: 'radio', name: `q-${q.id}`, value, checked: answer === value, onchange: () => onAnswer(value) }), label);
    const ex = q.example;
    return h('fieldset', { class: 'question' },
      h('legend', {}, q.title, q.priority === 'low' ? h('span', { class: 'priority-low' }, '優先度：低') : null),
      h('p', { class: 'q' }, q.q),
      h('p', { class: 'why' }, h('b', {}, 'なぜ大事？ '), q.why),
      ex ? h('p', { class: 'example' }, h('b', {}, '実際にあった例：'), ex.text, ' ',
        /^https:\/\//.test(ex.url) ? h('a', { href: ex.url, target: '_blank', rel: 'noopener noreferrer' }, `出典：${ex.source}（${ex.date}）`) : null) : null,
      howtoBox(q),
      q.count
        ? h('div', { class: 'choices' }, opt('yes', '0件を確認した'), opt('no', q.count.no), opt('unknown', '確認していない'))
        : h('div', { class: 'choices' }, opt('yes', 'している'), opt('partial', '一部だけ'), opt('no', 'していない'), opt('unknown', 'わからない')),
      q.result ? h('div', { class: `q-result q-result-${q.result.level}` },
        h('div', { class: 'q-result-head' }, badge(q.result.level), h('b', {}, q.result.level === 'danger' ? 'すぐに対応してください' : '対応を確認してください')),
        h('div', { class: 'finding-row todo' }, h('span', { class: 'row-label' }, 'すること'), h('p', {}, q.result.todo)),
        q.result.ask ? mailBox(requestMail([{ finding: q.result, where: '質問' }]), `${q.askTo || '保守業者'}へのメールの文`) : null) : null,
      q.ipa ? h('p', { class: 'ipa-ref' }, '参考：', outLink(IPA.guide, `IPA 自社診断 No.${q.ipa.join('・')}`)) : null);
  }

  // 機器・入口・VPN・社内システムの関係（図）
  function networkGuide() {
    const door = (cls, port, name, goals, note) => h('div', { class: `net-door ${cls}` },
      h('div', { class: 'net-port' }, h('b', {}, port), h('span', {}, name)),
      h('span', { class: 'net-arrow', 'aria-hidden': 'true' }, '→'),
      h('div', { class: 'net-goals' }, goals.map((g) => h('span', { class: 'net-goal' }, g)), h('p', { class: 'small' }, note)));
    return h('details', { class: 'more net-guide' },
      h('summary', {}, '機器・入口・VPN・社内システムの関係を図で見る'),
      h('p', {}, '会社を建物にたとえると、', h('b', {}, '住所（IPアドレス）が建物の場所、入口（ポート）が番号のついたドア'), 'です。どのドアが、中のどの機器につながるかは、会社ごとの設定で決まります。'),
      h('div', { class: 'net' },
        h('div', { class: 'net-out' }, 'インターネット（社外の社員・お客さん・攻撃者）'),
        h('div', { class: 'net-down', 'aria-hidden': 'true' }, '↓'),
        h('div', { class: 'net-box' },
          h('div', { class: 'net-title' }, '会社の出入口（例：ルーターや VPN 機器。住所は1つ）'),
          door('is-ok', '443番', 'VPN', ['販売管理', '勤怠', 'ファイル共有'], 'ID などを確かめてから、許可された社内システムにつなぐ'),
          door('is-danger', '445番', 'ファイル共有', ['NAS（共有ファイルの機器）'], 'VPN を通らずに、共有ファイルの入口まで来られる'),
          door('is-danger', '3389番', '遠隔操作', ['社長のパソコン'], 'VPN を通らずに、パソコンの入口まで来られる'))),
      h('h3', {}, '「一覧の1件」と「機器1台」「社内システム1つ」は、ぴったり対応しません'),
      h('ul', {},
        h('li', {}, h('b', {}, 'VPN 機器1台から、いくつもの社内システムにつなぐ'), '使い方がよくあります。社員用と保守業者用など、VPN 機器が2台以上ある会社もあります。'),
        h('li', {}, 'VPN を破られると、その先の社内システムまで被害が広がるおそれがあります。だから VPN の守りが大事です。'),
        h('li', {}, h('b', {}, '一覧の1件＝機器1台とは限りません。'), '1台の機器にいくつも名前がついていたり、1つの住所の後ろに、入口ごとに別の機器があったりします。'),
        h('li', {}, 'このツールで分かるのは、外側の入口までです。VPN の先にある社内システムは見えません。どの VPN からどのシステムにつながるかは、保守業者に「VPN からつながる社内システムの一覧をください」と聞いてください。')),
      h('h3', {}, '外からつながってよいかの見分け方'),
      h('table', { class: 'plain' }, h('tbody', {},
        h('tr', {}, h('th', {}, '社外の人も使うもの'), h('td', {}, 'ホームページ、ネットショップ、メールサーバー、VPN のつなぎ口'), h('td', {}, 'つながっていても普通（更新と設定は必要）')),
        h('tr', {}, h('th', {}, '社員や業者だけが使うもの'), h('td', {}, 'ファイル共有、パソコンの遠隔操作、データベース、機器の設定画面'), h('td', {}, '直接つながらないのが普通（VPN を通す）')),
        h('tr', {}, h('th', {}, '何か分からないもの'), h('td', {}, '用途の分からない入口'), h('td', {}, '何に使っているかを調べてから決める')))));
  }

  // 進み具合の表示
  function progressBox() {
    const el = h('div', { class: 'progress', hidden: true }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), h('span', { class: 'progress-text', 'aria-live': 'polite' }));
    return {
      el,
      show(text) { el.hidden = false; el.querySelector('.progress-text').textContent = text; },
      hide() { el.hidden = true; },
    };
  }

  function errorBox(message) {
    return h('div', { class: 'error-box', role: 'alert' }, message);
  }

  function jpDateTime(t) {
    const d = new Date(t);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  window.UI = { h, LEVEL, count, summaryBar, badge, requestMail, mailBox, findingCard, findingGroups, questionCard, helpCard, networkGuide, progressBox, errorBox, copyText, jpDateTime };
})();
