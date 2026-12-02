// =====================================================================
// app.js … 画面全体のまとめ役
//   - 診断の画面と「このツールについて」の切り替え（右上のボタン）
//   - 起動時に設定を読み込み、各画面を準備する
//   - 「このツールについて」の画面（脆弱性データの更新もここ）
// =====================================================================

(function () {
  'use strict';
  const { h, errorBox, progressBox } = window.UI;
  const { call, onProgress } = window.Api;

  // 右上のボタンで「このツールについて」を開き、もう一度押すと診断の途中に戻る
  const toggle = document.getElementById('about-toggle');
  let scrollBack = 0;
  toggle.addEventListener('click', () => {
    const about = document.getElementById('view-about');
    const open = about.hidden;
    if (open) scrollBack = window.scrollY;
    about.hidden = !open;
    document.getElementById('view-entrance').hidden = open;
    toggle.textContent = open ? '← 診断に戻る' : 'このツールについて';
    window.scrollTo({ top: open ? 0 : scrollBack, behavior: 'instant' });
  });

  // 左上のロゴを押すと、最初の画面に戻る（入力や結果があるときは、消えてよいか確かめる）
  document.getElementById('brand-home').addEventListener('click', () => {
    const message = '最初の画面に戻りますか？\n\n入力したアドレス、診断の結果、質問の答えは、すべて消えます。\n必要なら、先に「報告書を保存」で保存してください。';
    if (window.Entrance.hasWork() && !window.confirm(message)) return;
    const about = document.getElementById('view-about');
    if (!about.hidden) toggle.click(); // 「このツールについて」を開いていたら閉じる
    window.Entrance.reset();
    window.scrollTo({ top: 0, behavior: 'instant' });
  });

  function aboutView(info) {
    const root = document.getElementById('view-about');
    const status = h('p', {});
    const progress = progressBox();
    const err = h('div');
    const showStatus = (v) => {
      status.textContent = v.builtAt
        ? `脆弱性データ：${new Date(v.builtAt).toLocaleString('ja-JP')} 時点（実際に悪用された脆弱性 ${v.kevCount}件）`
        : '脆弱性データがありません。「最新に更新」を押してください。';
    };
    showStatus(info.vulndb);
    const update = h('button', { type: 'button', class: 'btn' }, '脆弱性データを最新に更新');
    update.addEventListener('click', async () => {
      update.disabled = true;
      err.replaceChildren();
      const stop = onProgress((m) => progress.show(m));
      progress.show('取得しています（1〜2分かかることがあります）');
      try {
        const v = await call('updateVulnDb', {});
        showStatus(v);
      } catch (e) {
        err.replaceChildren(errorBox(e.message));
      } finally {
        stop();
        progress.hide();
        update.disabled = false;
      }
    });

    root.replaceChildren(
      h('div', { class: 'card' },
        h('h1', {}, 'このツールについて'),
        h('p', { class: 'lead' }, '脆弱性チェッカーは、中小企業の情報システム担当の方が、会社のシステムの脆弱性を洗い出し、「何をすればいいか」まで分かるようにするための無料のツールです。'),
        h('h2', {}, 'このツールがすること・しないこと'),
        h('div', { class: 'grid2' },
          h('div', { class: 'do' }, h('h3', {}, 'すること'), h('ul', {},
            h('li', {}, '公開されている記録から、会社の機器やサービスを見つける'),
            h('li', {}, '自社のものと確認した機器だけを、Webページを見る程度の通信で確認する'),
            h('li', {}, '機器のバージョンを、実際に悪用された脆弱性の一覧と照合する'),
            h('li', {}, '危ないところと「何をすればいいか」「保守業者への依頼文」を示す'))),
          h('div', { class: 'dont' }, h('h3', {}, 'しないこと'), h('ul', {},
            h('li', {}, 'ログインを試す・パスワードを当てる'),
            h('li', {}, '脆弱性を実際に突く（攻撃する）'),
            h('li', {}, 'ポートスキャン（入口の番号を総当たりで調べる）'),
            h('li', {}, '診断結果・回答・ログを外部に送る'),
            h('li', {}, '「全体として安全です」と言い切る')))),
        h('h2', {}, '外部への問い合わせ'),
        h('table', { class: 'plain' }, h('tbody', {},
          h('tr', {}, h('th', {}, 'crt.sh / Cert Spotter'), h('td', {}, '証明書の公開記録'), h('td', {}, '送るもの：会社のドメイン名'), h('td', {}, '「会社の機器を探す」を押したとき')),
          h('tr', {}, h('th', {}, 'Shodan InternetDB'), h('td', {}, '外から見えている入口の公開データ'), h('td', {}, '送るもの：見つかったIPアドレス'), h('td', {}, '「会社の機器を探す」を押したとき')),
          h('tr', {}, h('th', {}, 'CISA KEV / NVD'), h('td', {}, '実際に悪用された脆弱性と、該当バージョンの範囲'), h('td', {}, '送るもの：なし'), h('td', {}, '下の「最新に更新」を押したとき')),
          h('tr', {}, h('th', {}, '診断対象（自社の機器）'), h('td', {}, '証明書・ログイン画面の確認'), h('td', {}, '機器1台あたり最大10回、1秒以上の間隔'), h('td', {}, '自社確認のチェックを入れて「診断する」を押したとき')))),
        h('h2', {}, '脆弱性データ'),
        status, h('div', { class: 'actions left' }, update), progress.el, err,
        h('p', { class: 'muted small' }, '実際に悪用された脆弱性の一覧（米国CISAのKEV）と、その該当バージョンの範囲（米国NISTのNVD）を組み合わせています。アプリに同梱されたデータは配布時点のものなので、ときどき更新してください。'),
        h('h2', {}, 'ご注意'),
        h('ul', {},
          h('li', {}, '自社が管理する機器・サイトにだけ使ってください。他人の機器を調べると、法律に触れたり業務妨害と受け取られたりするおそれがあります。'),
          h('li', {}, '保守業者が管理している機器は、事前に伝えてから診断してください（攻撃と誤解されないように）。'),
          h('li', {}, '結果は、入力された範囲・公開データ・回答に基づくもので、安全を保証するものではありません。'),
          h('li', {}, 'フィッシング（だましメール）や社内の人による不正は、このツールの対象外です。'))),
      window.UI.helpCard());
  }

  (async () => {
    let info;
    try {
      info = await call('info');
    } catch (e) {
      document.querySelector('main').prepend(errorBox(`起動に失敗しました：${e.message}`));
      return;
    }
    window.PORT_LEVELS = info.ports;
    window.Entrance.init(info);
    aboutView(info);
  })();
})();
