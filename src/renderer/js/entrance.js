// =====================================================================
// entrance.js … 「弱点チェック」画面（このツールのいちばん大事な機能）
//
//   ステップ1：会社のアドレス（VPN・ホームページ・メール）を入れる → 「会社の機器を探す」
//   ステップ2：見つかった機器を確認し、自社のものを選ぶ → 「診断する」
//   ステップ3：結果（今すぐ対応 / 要確認 / OK）、質問コーナー、報告書
// =====================================================================

(function () {
  'use strict';
  const { h, summaryBar, findingGroups, networkGuide, progressBox, errorBox, copyText, jpDateTime, LEVEL, requestMail } = window.UI;
  const { call, onProgress } = window.Api;

  const root = document.getElementById('view-entrance');

  // 質問コーナーの質問（外から分からない、侵入を防ぐための大事な対策）
  const QUESTIONS = [
    {
      id: 'mfa', ipa: [3], title: 'VPN の多要素認証',
      q: 'VPN にログインするとき、パスワードに加えて、スマホへの通知やワンタイムコードなどの確認（多要素認証）をしていますか？（保守業者用のIDも含めて、全員に）',
      why: 'VPN からの侵入の多くは、推測されたり盗まれたりしたパスワードで入られています。多要素認証があれば、パスワードだけでは入れません。',
      noLevel: 'danger', todo: 'VPN に多要素認証を設定してください。多くの機器で、追加費用なし、またはわずかな費用で使えます。',
      ask: 'VPN のログインに多要素認証を設定してください。',
    },
    {
      id: 'dormant', ipa: [4], title: '使っていないIDの停止', count: { no: '止めていないIDがある' },
      q: 'VPN やリモート接続のユーザー（ID）の一覧を社員の名簿と見比べ、辞めた人・異動した人・しばらく使っていない人・誰のものか分からないIDのうち、止めていないものを数えてください。保守業者用の一時的なIDも含めます。0件ですか？',
      why: '使われていないIDは、乗っ取られても気づく人がいません。退職者や業者のIDが侵入に使われた事例もあります。',
      noLevel: 'danger', todo: 'VPN 機器のユーザー一覧を出し、今いる人・今必要な業者以外のIDを無効にしてください。年に1回以上見直す日を決めてください。',
      ask: 'VPN 機器のユーザー一覧をください。退職者・使っていない業者用などの不要なIDを無効にしたいです。',
    },
    {
      id: 'adminpw', ipa: [3, 18], title: '機器の管理者パスワード', count: { no: '当てはまるものがある' },
      q: 'VPN 機器やルーターなどの管理者パスワードのうち、「初期設定のまま」「12文字より短い」「ほかでも使っている」のどれかに当てはまるものを数えてください。0件ですか？',
      why: '初期パスワードや「会社名＋数字」のようなものは、真っ先に試されます。管理者の権限を取られると、ネットワークの中を自由に探られます。',
      example: { text: 'アサヒグループでは、パスワードの弱点を突かれて管理者の権限を持つアカウントを奪われ、ネットワークの中を探られたと説明されています（報道）。', date: '2025年11月27日 報道', url: 'https://internet.watch.impress.co.jp/docs/news/2066872.html', source: 'INTERNET Watch' },
      noLevel: 'danger', todo: '管理者パスワードを、12文字以上で、ほかで使っていないものに変えてください。',
      ask: 'VPN 機器・ルーターの管理者パスワードが初期値や推測しやすいものになっていないか確認し、変更をお願いします。',
    },
    {
      id: 'support', ipa: [1], title: '機器のサポート期限',
      q: 'VPN 機器やルーターは、メーカーのサポート期限内（修正版がまだ出る機種）ですか？',
      why: 'サポートが切れた機器は、新しい脆弱性が見つかっても修正が出ません。直す方法のない入口になります。',
      noLevel: 'danger', todo: 'サポート期限が切れた機器は、後継機への入れ替えを計画してください。入れ替えまでは使う人を絞り、多要素認証を必ず有効にしてください。',
      ask: 'VPN 機器・ルーターのメーカーのサポート期限を教えてください。切れている場合は入れ替えの見積もりをお願いします。',
    },
    {
      id: 'remote', ipa: [18], title: '使っていない遠隔接続の停止',
      q: 'リモートデスクトップ（パソコンを遠隔で操作する仕組み）や Telnet（暗号化なしの遠隔操作）など、使っていない遠隔接続を止めていますか？',
      why: '使っていない遠隔接続は、更新も見張りもされないまま残りがちで、侵入の入口になります。このツールで見つからなくても、設定が残っていることがあります。',
      noLevel: 'danger', todo: '使っていない遠隔接続は止めてください。必要なものは、インターネットから直接つなげないようにし、VPN を通してだけ使うようにしてください。',
      ask: 'リモートデスクトップ・Telnet などの遠隔接続の設定を一覧にし、使っていないものは停止、必要なものは VPN 経由だけにしてください。',
    },
    {
      id: 'update', ipa: [1, 18], tier: 'extra', title: '更新の担当',
      q: '機器に脆弱性が見つかったとき、誰が・何日以内に更新するか決まっていますか（保守契約に入っていますか）？',
      why: '修正版が出てから攻撃が始まるまで、数日しかないこともあります。担当が決まっていないと、更新が何か月も遅れます。',
      noLevel: 'warn', todo: '保守業者と「修正版が出たら何日以内に更新するか」を決めてください。',
      ask: 'VPN 機器の脆弱性の修正版が出たとき、何日以内に更新してもらえるか決めさせてください。',
      example: { text: 'デジタル庁のガバメントソリューションサービス（GSS）では、VPN 機器の脆弱性を利用して侵入され、個人情報を含むファイルの一部が漏えいした可能性があると発表されました。', date: '2026年9月11日 公表', url: 'https://www.digital.go.jp/news/2026-0911-01', source: 'デジタル庁' },
    },

    // ---- Webサイト・アプリ・データ（外からは確かめられない、大きな流出の入口） ----
    {
      id: 'webaudit', ipa: [19], group: 'web', title: 'Webサイト・アプリの脆弱性診断',
      q: 'お客さん向けのWebサイトやアプリは、公開前や大きな改修のあとに、専門の会社の脆弱性診断を受けていますか？',
      why: 'Webサイトやアプリの作りの穴は、外から見ただけでは分かりません（見つけるには攻撃と同じことをする必要があるので、このツールでは調べません）。プロの診断と部品の更新が、いちばん確実な対策です。',
      noLevel: 'warn', todo: '制作会社や専門の会社に、脆弱性診断を依頼してください。診断の報告書は受け取って保管し、見つかった問題が直ったかも確かめてください。',
      ask: 'お客さん向けのWebサイト・アプリについて、次の3点を教えてください。①脆弱性診断を最後に実施した日 ②使っている部品（ソフト・プラグイン・ライブラリ）の更新の担当者 ③診断の報告書をいただけるか',
      example: { text: 'タイムズカーでは、Webシステムの脆弱性を悪用され、最大約660万件の会員情報が漏えいしました。', date: '2026年9月29日 公表', url: 'https://www.park24.co.jp/news/2026/09/20260929-1.html', source: 'パーク24' },
    },
    {
      id: 'webparts', ipa: [19], group: 'web', title: 'ホームページのソフトの更新の担当',
      q: 'WordPress などのホームページ作成ソフト、その追加機能（プラグイン）、サイトを作るときに使った部品（フレームワーク）について、誰が・どのくらいの間隔で更新するか決まっていますか？',
      why: 'ホームページの乗っ取りでは、古いままのソフトや追加機能の弱点がよく使われます。追加機能は数が多く、気づかないうちに古くなります。担当と間隔が決まっていないと、何年も放置されがちです。',
      noLevel: 'warn', todo: '制作会社や担当者と「誰が・月に何回・何を更新するか」を決め、保守契約に入れてください。使っていない追加機能は削除してください。',
      ask: 'ホームページで使っている WordPress・プラグイン・フレームワークの更新の担当者と頻度を決めさせてください。今のバージョンと、最後に更新した日も教えてください。',
    },
    {
      id: 'admin', group: 'web', title: '管理画面の守り',
      q: 'Webサイトやネットショップなどの管理画面は、社内など決まった場所からしか開けないようにし、多要素認証を付け、辞めた人のIDを止めていますか？',
      why: '管理画面に入られると、全部のお客さんの情報を持ち出されます。開ける場所を絞り、パスワードだけで入れないようにするのが確実な守りです。最初の画面の「ほかにも分かるものがある場合」で管理画面のアドレスを入れて診断すると、このパソコンから開けるかを確かめられます。',
      noLevel: 'danger', todo: '管理画面を、社内や決まったIPアドレスからしか開けないように制限し、全員に多要素認証を設定してください。辞めた人や使っていないIDは止めてください。',
      ask: 'サイト・サービスの管理画面について、接続元の制限（社内・決まったIPアドレスのみ）と、全アカウントへの多要素認証の設定、使っていないIDの停止をお願いします。',
    },
    {
      id: 'data', group: 'web', tier: 'extra', title: 'いらないデータを持たない',
      q: '退会した人の情報や、もう使わない身分証の画像・カード番号などを、決まった期間が過ぎたら消していますか？',
      why: '侵入を完全に防ぐことはできません。でも、持っていないデータは盗まれません。いらないデータを捨てるだけで、被害の大きさが変わります。',
      noLevel: 'warn', todo: 'データごとに「いつまで持つか」を決め、過ぎたものを消す仕組みを作ってください。身分証の画像は、確認が終わったら消すのが基本です。',
      ask: '保有している顧客データ（退会者の情報・身分証の画像など）の保存期間を確認し、不要なものを削除する仕組みを相談させてください。',
      example: { text: 'タイムズカーの件では、退会した人の情報や、運転免許証などの画像（約160万件）も漏えいの対象になりました。', date: '2026年9月29日 公表', url: 'https://www.park24.co.jp/news/2026/09/20260929-1.html', source: 'パーク24' },
    },
    {
      id: 'testdata', group: 'web', title: 'テスト環境に本物のデータを置かない',
      q: 'テスト用・検証用の環境に、本物のお客さんのデータを置かないようにしていますか？',
      why: 'テスト環境は本番より守りが甘くなりがちです。そこに本物のデータがあると、そこから漏れます。',
      noLevel: 'danger', todo: 'テスト環境には、作り物のデータか、個人が分からないよう加工したデータだけを使ってください。今あるテスト環境に本物のデータが残っていないかも確認してください。',
      ask: 'テスト・検証用の環境に、本物の顧客データが置かれていないか確認してください。置かれていれば削除をお願いします。',
      example: { text: '楽天証券では、テスト環境で管理していた情報の一部が、外部に漏えいしたおそれがあると発表されました（報道）。', date: '2026年11月17日 報道', url: 'https://www.itmedia.co.jp/news/article/2611/17/2000003275/', source: 'ITmedia NEWS' },
    },
    {
      id: 'oldsite', ipa: [19], group: 'web', title: '面倒を見ていないサイトを残さない',
      q: '終わったキャンペーンのページや使い終わったテスト環境など、誰も更新していないサイトは閉じていますか？（今も使っていて、担当者が更新しているサイトは、いくつあってもかまいません）',
      why: '手入れされているサイトなら問題ありません。危ないのは、誰も見ていないサイトです。中のソフトが古いまま残り、乗っ取られても気づけません。',
      noLevel: 'warn', todo: '会社が公開しているサイトを一覧にして担当者を決め、担当者がいない・使っていないものは閉じてください。開発やテストで作ったIDは削除してください。',
      ask: '公開中のサイト・テスト環境の一覧を出し、使っていないものの閉鎖と、開発・テスト用IDの削除をお願いします。',
    },
    {
      id: 'publicfile', ipa: [19], group: 'web', tier: 'extra', title: 'ホームページに置くファイルの確認',
      q: 'ホームページに置いたファイル（PDF・Excel・画像・控えのファイルなど）は、アドレスが分かれば誰でも開けます。置く前に、お客さんの名簿など見せてはいけない情報が入っていないかを確認していますか？',
      why: '攻撃されなくても、置いてあるだけで誰でも読めてしまいます。古いファイルの置き忘れも起こりがちです。',
      noLevel: 'warn', todo: '公開前の確認を担当者の手順に入れてください。今公開しているファイルも見直し、いらないものは削除してください。',
      ask: '公開しているサイトに、個人情報などの公開してはいけないファイルや古いファイルが残っていないか確認してください。',
    },
    {
      id: 'vendor', ipa: [22, 23], group: 'web', title: '委託先に預けたデータの把握',
      q: 'メール配信・問い合わせ管理などの委託先に、どのお客さんのデータを預けているか把握し、委託先にも点検をお願いしていますか？',
      why: '委託先が入られると、自社に落ち度がなくてもお客さんの情報が漏れます。委託先のサービスを自社で勝手に調べることはできないので、確認をお願いするのが正しい方法です。',
      noLevel: 'warn', todo: '委託先ごとに「預けているデータ」を一覧にし、結果画面の「委託先にも点検をお願いする」にあるメールの文で、点検をお願いしてください。',
      ask: '弊社のデータをお預けしている委託先の一覧と、それぞれに預けているデータの種類をまとめさせてください。',
      example: { text: 'メール配信サービス「アララ メッセージ」への不正アクセスで、サービスを利用していた多くの企業の顧客メールアドレスが持ち出されました。', date: '2026年11月4日 利用企業の公表', url: 'https://corp.infomart.co.jp/news/20261104_6211/', source: 'インフォマート' },
    },
    // ---- ネットショップ（最初の画面でログイン画面のアドレスを入れた会社だけに出す） ----
    {
      id: 'shop-iplimit', group: 'shop', askTo: '制作会社・ネットショップの提供元', title: 'ログインの回数制限',
      q: '同じ場所（IPアドレス）から短い時間に何度もログインされたとき、自動で止めていますか？',
      why: 'よそで漏れた ID とパスワードの組を順に試す攻撃（リスト型攻撃）では、同じ場所から大量に試されることがあるためです。1つの ID で何回か間違えると止める仕組み（アカウントロック）だけでは、ID を変えながら試されると防ぎにくくなります。',
      noLevel: 'danger', todo: 'ネットショップの管理画面やサーバーの設定で、IPアドレスごとのログイン回数の制限を有効にしてください。会社や携帯電話の回線では、何人ものお客さんが同じIPアドレスになることがあるので、回数は制作会社や提供元と相談して決めます。',
      ask: 'ネットショップのログイン画面に、IPアドレスごとのログイン回数の制限を設定してください。適切な回数も相談させてください。',
      example: { text: '無印良品ネットストアでは、よそで漏れたID・パスワードを使った多数のログイン試行（リスト型攻撃）で、約27万件に不正ログインされた可能性があると発表されました（報道）。', date: '2026年11月9日 発表', url: 'https://netshop.impress.co.jp/n/2026/11/16/17040', source: 'ネットショップ担当者フォーラム' },
    },
    {
      id: 'shop-mfa', group: 'shop', askTo: '制作会社・ネットショップの提供元', title: 'お客さんの多要素認証',
      q: 'お客さんがログインするとき、パスワードに加えて、スマホへの確認コードなど（多要素認証）を使えるようにしていますか？',
      why: 'パスワードがよそで漏れていても、もう1つの確認があれば入られにくくなります。リスト型攻撃への強い対策の1つです。',
      noLevel: 'danger', todo: 'お客さんが多要素認証を使えるようにし、利用を呼びかけてください。',
      ask: 'ネットショップの会員ログインに、多要素認証（確認コードなど）を追加してください。',
    },
    {
      id: 'shop-global', group: 'shop', askTo: '制作会社・ネットショップの提供元', title: 'ログイン失敗の急増に気づく',
      q: 'サイト全体でログインの失敗が急に増えたとき、通知が来る、または自動で止まる仕組みがありますか？',
      why: '攻撃者は、IPアドレスを次々に変えて試すことがあります。その場合、IPアドレスごとの制限だけでは止まりません。',
      noLevel: 'warn', todo: 'ログインの失敗が普段より大きく増えたとき、担当者に通知が来るようにしてください。',
      ask: 'ネットショップでログインの失敗が急に増えたときに、通知が来るように設定してください。',
    },
    {
      id: 'shop-unusual', group: 'shop', askTo: '制作会社・ネットショップの提供元', title: 'いつもと違うログインの確認',
      q: 'いつもと違う国や端末からのログインのとき、メールの確認コードなど、追加の確認をしていますか？',
      why: '正しいパスワードが盗まれていても、追加の確認があれば乗っ取りを防ぎやすくなります。',
      noLevel: 'warn', todo: 'いつもと違う国や端末からのログインのとき、追加の確認をするようにしてください。',
      ask: 'ネットショップで、いつもと違う国や端末からログインされたときに、追加の確認（メールの確認コードなど）を求める設定をお願いします。',
    },
    {
      id: 'shop-dormant', group: 'shop', askTo: '制作会社・ネットショップの提供元', title: '長く使われていない会員の整理',
      q: '長いあいだ使われていない会員アカウントを、定期的に止めたり消したりしていますか？',
      why: '使われていないアカウントは、乗っ取られても本人が気づきにくく、ポイントの不正利用などにつながります。',
      noLevel: 'warn', todo: '「何年ログインがなければ止めるか」を決め、会員にお知らせしてから止めてください。',
      ask: 'ネットショップで、長いあいだログインのない会員アカウントを止める仕組みについて相談させてください。',
    },

    // ---- 入られても立ち直るため（ランサムウェアへの備え） ----
    {
      id: 'allmfa', ipa: [3], group: 'recover', title: '管理者アカウントの多要素認証', count: { no: '設定していないものがある' },
      q: 'メール・クラウドのサービス・社内システム・サーバーの管理者アカウントの一覧を出し、多要素認証が設定されていないものを数えてください。委託先（保守業者など）に渡している管理者アカウントも含めます。0件ですか？',
      why: '管理者アカウントを1つでも取られると、会社全体のシステムに入られます。「この業者だけは例外」のような1件の抜けから入られた事例があります。',
      noLevel: 'danger', todo: '管理者アカウントすべてに、例外なく多要素認証を設定してください。委託先に渡しているものも同じです。そのあと、社員全員のメールやクラウドのアカウントにも広げてください。',
      ask: 'メール・クラウドサービス・社内システム・サーバーの管理者アカウントの一覧と、それぞれの多要素認証の設定状況をください。設定されていないもの（委託先用を含む）は、例外なく設定をお願いします。',
      example: { text: 'アスクルでは、業務委託先に渡していた管理者アカウントの一部に、例外的に多要素認証を適用しておらず、そのIDとパスワードが漏れて不正に使われたと報告されました。', date: '2025年12月12日 公表', url: 'https://pdf.irpocket.com/C0032/PDLX/O3bg/N4O3.pdf', source: 'アスクル（第13報）' },
    },
    {
      id: 'backup', ipa: [5], group: 'recover', title: '切り離したバックアップ',
      q: 'バックアップ（データの控え）を、普段のネットワークから切り離した場所にも持っていますか？（外付けの機器を外して保管する、書き換えできない形でクラウドに保存する、など）',
      why: 'ランサムウェアは、同じネットワークにつながっているバックアップも一緒に暗号化します。切り離した控えがあれば、身代金を払わずに戻せる可能性が高くなります。',
      noLevel: 'danger', todo: '大事なデータのバックアップを、普段のネットワークから切り離した場所にも置いてください（外付けの機器は控えを取るときだけつないで外して保管する、書き換えできない設定のクラウド保存を使う、など）。',
      ask: 'バックアップの保存場所を教えてください。普段のネットワークから切り離した控え（取り外した機器や、書き換えできないクラウド保存）も用意したいです。',
      example: { text: 'ニコニコ（ドワンゴ）では、攻撃されたデータセンターのバックアップも暗号化された可能性があると説明されました。一方、外部のクラウドに置いていた動画データは無事でした。', date: '2024年6月14日 報道', url: 'https://www.itmedia.co.jp/news/spv/2406/14/news183.html', source: 'ITmedia NEWS' },
    },

    // ---- できれば答えてほしい質問（さらに守りを固める・早く立ち直る） ----
    {
      id: 'restore', ipa: [5], group: 'recover', tier: 'extra', title: 'バックアップから戻す練習',
      q: 'バックアップから実際にデータやシステムを戻す練習をして、何日で戻せるかを把握していますか？',
      why: '控えや手順書があっても、試したことがなければ戻せるとは限りません。控えが一緒に壊されていたり、戻す先の機器がなかったりすると、手順どおりに進めないからです。',
      noLevel: 'warn', todo: 'まずファイル1つを控えから戻してみてください。次に、下の「もしものときの手順書」の一覧を埋め、年に1回以上その手順で戻して、何日かかるかを書き出してください。',
      ask: 'バックアップから戻す練習を一緒にやらせてください。主要なシステムが何日で戻せるかも教えてください。',
      example: { text: 'ニコニコでは、予備の機器もバックアップも用意していたものの、データセンターのサーバーがまとめて使えなくなる事態は想定を超えていたとして、復旧に1か月以上かかる見通しが示されました。', date: '2024年6月14日 報道', url: 'https://www.itmedia.co.jp/news/spv/2406/14/news183.html', source: 'ITmedia NEWS' },
    },
    {
      id: 'irplan', ipa: [24], group: 'recover', tier: 'extra', title: '緊急時の手順',
      q: '攻撃に気づいたとき、どの機器をネットワークから切り離すか、誰に連絡するかを決めて、紙でも持っていますか？',
      why: '攻撃中はパソコンもメールも使えないことがあります。手順が決まっていないと、止めるのが遅れて被害が広がります。',
      noLevel: 'warn', todo: '下の「もしものときの手順書」の「何も用意がない場合は、まずこの3つ」から始めてください。ひな形を印刷して書き込み、紙で保管して、年に1回は見直してください。',
      ask: '攻撃に気づいたときに切り離す機器とその方法、緊急時の連絡先を、一緒に1枚にまとめさせてください。',
      example: { text: 'ニコニコでは、遠隔でサーバーを止めても攻撃者に遠隔で起動され続けたため、電源と通信のケーブルを物理的に抜いて止めたと報じられています。', date: '2024年6月14日 報道', url: 'https://www.itmedia.co.jp/news/spv/2406/14/news183.html', source: 'ITmedia NEWS' },
    },
    {
      id: 'spread', group: 'recover', tier: 'extra', title: '大事なシステムを1か所に集めない',
      q: '大事なデータやシステムを、1つの場所（1つのサーバー室・1つのデータセンター）にまとめて置いていませんか？（分けて置いていれば「している」）',
      why: '1か所にまとめていると、そこが攻撃されたときに全部が一度に止まります。分けて置いていれば、無事な方で仕事を続けられます。',
      noLevel: 'warn', todo: '特に大事なデータやシステムは、別の場所（クラウドや別のサーバー）にも置いて、片方が止まっても続けられるようにしてください。',
      ask: '大事なデータとシステムが1か所にまとまっていないか確認し、別の場所にも分けて置く方法を相談させてください。',
      example: { text: 'ニコニコでは、攻撃されたデータセンターのシステムは止まりましたが、外部のクラウドで動かしていた動画のシステムとデータは被害を受けませんでした。', date: '2024年6月14日 報道', url: 'https://www.itmedia.co.jp/news/spv/2406/14/news183.html', source: 'ITmedia NEWS' },
    },
    {
      id: 'netsep', group: 'recover', tier: 'extra', title: '社内の通信を必要なものだけにする',
      q: '拠点や社員のパソコンから、サーバー（サーバー室・データセンター）へつながる通信を、仕事に必要なものだけに絞っていますか？（どのパソコンからでも、どのサーバーにも自由につながる状態でなければ「している」）',
      why: '1台のパソコンや1つの拠点に入られたとき、社内のどこへでもつながる状態だと、そこから全部のサーバーに被害が広がります。通る道を絞っておけば、被害を一部で止められます。',
      noLevel: 'warn', todo: '保守業者と、拠点・部署・パソコンからサーバーへ「どの通信を通すか」の一覧を作り、それ以外はファイアウォール（通信の関所）で止めてください。サーバーの管理用の通信は、管理用のパソコンからだけ通すようにしてください。',
      ask: '拠点や社員のパソコンからサーバーへの通信が、業務に必要なものだけに制限されているか確認してください。されていなければ、通す通信の一覧づくりと制限をお願いします。',
    },
    {
      id: 'logs', group: 'recover', tier: 'extra', title: '記録（ログ）を消されない場所に残す',
      q: 'VPN・サーバー・管理者の操作の記録（ログ）を、機器とは別の、攻撃者に消されない場所に残し、ときどき見ていますか？',
      why: '記録がないと、いつ・どこから入られたか、何を持ち出されたかが分かりません。攻撃者は記録を消そうとするので、機器の中だけでなく別の場所に残すことが大事です。気づくのが早いほど、被害は小さくなります。',
      noLevel: 'warn', todo: 'VPN 機器・サーバー・主なクラウドのサービスの記録を、別の保存先（記録を集めるサービスや、書き換えできない保存場所）に送るよう設定し、何か月残すかを決めてください。月に1回は、知らない場所からのログインがないかを見てください。',
      ask: 'VPN 機器・サーバー・管理者操作のログが、機器とは別の場所に保存される設定（保存期間を含む）になっているか確認してください。なっていなければ、設定と、定期的に確認する方法を相談させてください。',
      example: { text: 'アスクルでは、当時の記録（ログ）が削除されていたため、原因を完全には突き止められないと報告されました。データセンターのサーバーは24時間の見張りもされていませんでした。', date: '2025年12月12日 公表', url: 'https://pdf.irpocket.com/C0032/PDLX/O3bg/N4O3.pdf', source: 'アスクル（第13報）' },
    },
    {
      id: 'adminsep', group: 'recover', title: '管理者の権限を分ける',
      q: 'サーバーや機器の管理には、普段の仕事用とは別の管理者専用アカウントを使い、その管理画面は普段の社内ネットワークから開けないようにしていますか？',
      why: '普段のアカウントが盗まれても、管理者の権限まで取られなければ、全部のサーバーを止められることは防げます。',
      noLevel: 'warn', todo: '管理者専用のアカウントを作り、多要素認証を付けてください。サーバーや機器の管理画面は、管理用のパソコンからだけ開けるようにしてください。',
      ask: 'サーバーや機器の管理に、普段用とは別の管理者アカウントを使えるようにし、管理画面を開ける場所を限定してください。',
    },
  ];

  // 質問ごとの「調べ方」。{domain} は自社のドメインに置き換えて表示する
  const HOWTO = {
    "shop-iplimit": [
      "ネットショップの管理画面で「不正ログイン対策」「ログイン試行回数」「IP制限」などの設定を探す（管理者のログインだけでなく、お客さんのログインにも効くかを確かめる）",
      "見つからなければ、制作会社か提供元に「お客さんのログインに、IPアドレスごとの回数制限はありますか」と聞く"
    ],
    "shop-mfa": [
      "自分で会員登録をしている場合は、会員ページの「セキュリティ」「二段階認証」などの設定を見る",
      "制作会社か提供元に「お客さんも多要素認証を使えますか。必須にできますか」と聞く"
    ],
    "shop-global": [
      "制作会社か提供元に「サイト全体でログインの失敗が増えたら、誰に通知が来ますか」と聞く"
    ],
    "shop-unusual": [
      "制作会社か提供元に「いつもと違う国や端末からのログインでは、追加の確認がありますか」と聞く"
    ],
    "shop-dormant": [
      "ネットショップの管理画面で、会員を「最後にログインした日」で並べられるかを見る",
      "見られなければ、制作会社か提供元に「2年以上ログインのない会員は何人いますか」と聞く"
    ],
    "mfa": [
      "社外から自分で VPN につないでみて、パスワードのほかに確認コードやスマホの通知を求められるかを見る",
      "保守業者に「VPN の全員（保守業者用のIDも含む）に多要素認証がかかっていますか」と聞く"
    ],
    "dormant": [
      "VPN 機器の管理画面か保守業者から、ユーザー（ID）の一覧をもらう",
      "社員の名簿と見比べて、辞めた人・異動した人・誰のものか分からないIDに印を付ける",
      "一覧に「最後に使った日」があれば、長く使われていないIDも確かめる",
      "印を付けたIDのうち、まだ止めていないものを数える"
    ],
    "adminpw": [
      "VPN 機器・ルーター・NAS など、管理者パスワードのある機器を書き出す",
      "それぞれ、設置したときの書類や本体のシールに書かれたパスワードのままになっていないかを見る",
      "保守業者に「管理者パスワードは初期設定から変えていますか。12文字以上ですか。ほかの機器と同じものを使っていませんか」と聞き、当てはまる機器を数える"
    ],
    "support": [
      "機器の本体のシールで、メーカー名と型番を確かめる",
      "メーカーのサイトで「型番　サポート終了」を調べる",
      "保守業者に「この機器の修正版は、いつまで出ますか」と聞く"
    ],
    "remote": [
      "各パソコン（Windows 11）で「設定」→「システム」→「リモート デスクトップ」がオンになっていないかを見る",
      "「設定」→「アプリ」で、遠隔操作ソフト（TeamViewer、AnyDesk、Chrome リモート デスクトップ など）が入っていないかを見る",
      "ルーターの管理画面で「ポート開放」「ポートフォワーディング」「静的NAT」などの一覧を見る（外から社内につなげる設定です）。分からなければ保守業者に一覧をもらう",
      "見つかったもの一つずつについて「誰が・何に使っているか」を確かめる。答えられないものは、保守業者に伝えたうえで停止し（削除はしない）、困る人が出ないかを様子見する"
    ],
    "update": [
      "保守の契約書を見るか、保守業者に「修正版が出たら知らせて、更新もしてもらえますか。何日以内ですか」と聞く"
    ],
    "webaudit": [
      "サイトを作った会社に「脆弱性診断を最後に受けたのはいつですか。報告書をいただけますか」と聞く",
      "報告書があれば、見つかった問題が「対応済み」になっているかを見る"
    ],
    "webparts": [
      "WordPress なら、管理画面の「ダッシュボード」→「更新」で、更新待ちのものがないかを見る",
      "制作会社に「使っているソフト・プラグインの一覧と、最後に更新した日を教えてください」と聞く",
      "「保守契約に、ソフトの更新は入っていますか。誰が、月に何回しますか」と聞く"
    ],
    "admin": [
      "会社の外の回線（スマホの回線など）で自社の管理画面を開いてみる。ログイン画面が出るなら、開ける場所は制限されていません",
      "ログインするとき、パスワードのほかに確認コードを聞かれるかを見る"
    ],
    "data": [
      "お客さんのデータの置き場所（ネットショップ・表計算ファイル・クラウドなど）を書き出し、いちばん古いデータがいつのものかを見る"
    ],
    "testdata": [
      "テスト環境があるかを担当者・制作会社に聞く。あれば、実在のお客さんの名前やメールアドレスが入っていないかを見る"
    ],
    "oldsite": [
      "このツールの機器の一覧で「テスト用・古い機器かも」の印がついた名前を確かめる",
      "ドメイン代・サーバー代・クラウドの請求書を見て、何の支払いか分からないものを探す",
      "制作会社と各部署に「会社の名前で公開しているサイト（キャンペーン・採用・イベント用を含む）」を聞いて、一覧にする",
      "一覧で担当者の名前が書けないサイトが、閉じる候補です。閉じる前に、中身の控えを取っておく"
    ],
    "publicfile": [
      "ホームページの担当者・制作会社に、サーバーに置いてあるファイルの一覧をもらう",
      "名簿・顧客・backup・old などの名前や、.xlsx .csv .zip .sql で終わるファイルを探す",
      "検索サイトで「site:{domain} filetype:xlsx」（xlsx を csv や pdf に変えても）と検索し、出てくるものを確かめる（出てこなくても、無いとは限りません）",
      "見せてはいけないものは、ページのリンクを消すだけでなく、ファイルそのものを削除する"
    ],
    "vendor": [
      "請求書や契約から、お客さんの情報を渡している会社・サービス（メール配信、問い合わせ管理、発送、会計、クラウド保存など）を書き出す"
    ],
    "allmfa": [
      "メール（Microsoft 365・Google Workspace など）やクラウドのサービスの管理画面で、管理者の役割を持つアカウントの一覧を出す",
      "社内システムやサーバーの管理者アカウントは、保守業者に一覧をもらう（業者に渡しているものも含める）",
      "それぞれ多要素認証が「必須」になっているかを見て、なっていないものを数える",
      "一覧が出せない・数えていない場合は「確認していない」を選ぶ"
    ],
    "backup": [
      "担当者に「控えはどこにありますか」と聞き、その機器が普段社内ネットワークにつながったままかを確かめる",
      "NAS（ネットワークにつなぐ保存装置）や外付けディスクがつなぎっぱなしなら、「切り離した控え」には当たりません"
    ],
    "restore": [
      "最後に戻す練習をした日と、かかった時間を言えるかを確かめる。言えなければ「していない」です"
    ],
    "irplan": [
      "この画面の「もしものときの手順書」の一覧と見比べる"
    ],
    "spread": [
      "大事なシステムと、その控えが、それぞれどこ（どの部屋・どのサービス）にあるかを書き出す"
    ],
    "netsep": [
      "保守業者に「社員のパソコンから、すべてのサーバーの管理画面や共有フォルダにつながりますか」と聞く",
      "「拠点どうし・部署どうし・サーバーとのあいだの通信を、ファイアウォールで分けていますか」と聞く",
      "ネットワークの図（構成図）があればもらい、区切りがあるかを見る（図がない場合も、絞っていないことが多いです）"
    ],
    "logs": [
      "保守業者に「VPN 機器やサーバーのログは、何日分、どこに残っていますか。機器の外にも送っていますか」と聞く",
      "「最後にログを見たのはいつですか。誰が見ていますか」と聞く。答えられなければ「していない」です"
    ],
    "adminsep": [
      "サーバーや機器の管理に使うIDを確かめ、普段メールに使うIDと同じでないかを見る"
    ]
  };

  // 委託先に送る確認文（自社では委託先の設備を調べられないので、点検をお願いする）
  const VENDOR_TEXT = `件名：お預けしているデータの安全対策についてのご確認のお願い

ご担当者様

弊社では、お客様の情報を守るため、「脆弱性チェッカー」という無料のソフト（会社のシステムの脆弱性を点検するもの）を使って、社内のシステムの点検を行っています。
あわせて、弊社のデータをお預けしている委託先の皆様にも、安全対策の確認をお願いしております。

近年、委託先のサービスが不正アクセスを受け、そのサービスを利用していた多くの企業のお客様情報が流出する事件が起きています。
お手数ですが、弊社のデータをお預かりいただいているサービスについて、次の点を教えていただけますでしょうか。

1. 弊社のデータを見られる管理画面や、保守用のアカウントに、例外なく多要素認証（パスワードに加えて、スマホなどでも確認する仕組み）を設定しているか
2. その管理画面が、インターネット上のどこからでも開ける状態になっていないか（御社の事務所や、決まったIPアドレスからしか開けないようにしているか）
3. 弊社のデータを扱うサーバーや、管理画面・VPN 機器など、インターネットからつながる部分について、メーカーから修正版が出たときに、誰が・何日以内に更新しているか
4. 弊社のデータのうち、不要になったものを削除しているか
5. 弊社のデータを扱う作業を別の会社に任せている（再委託している）場合、その会社名と、その会社でも上の1〜4と同じ対策がとられているか

また、御社でも脆弱性チェッカーなどで、インターネットに公開している機器の点検をしていただけますと幸いです（脆弱性チェッカーは無料で使えます）。

お忙しいところ恐れ入りますが、ご回答をお願いいたします。
よろしくお願いいたします。

（会社名・部署名・氏名）`;

  // 最初の状態（ロゴを押して最初に戻るときも、これで作り直す）
  const freshState = () => ({
    step: 1,
    form: { domain: '', sites: '', shops: '', hosts: '', ips: '', domains: '', admins: '' },
    discovery: null,
    selected: new Set(),
    confirmed: false,
    results: null,
    versionFindings: {}, // `${入口}|${製品id}` → 質問コーナーで照合した結果
    answers: {},         // 質問の id → 'yes' | 'partial' | 'no' | 'unknown'（数える形の質問は yes＝0件を確認した、no＝ある、unknown＝確認していない）
    howtoOpen: new Set(), // 「調べ方」を開いている質問
    openDevices: new Set(), // 詳細を開いている機器
    planChecks: new Set(), // 手順書の一覧でチェックした項目
    info: null,
  });
  const state = freshState();

  // -------------------------------------------------------------------
  // 画面の描き直し（ステップごと）
  // -------------------------------------------------------------------
  function render() {
    root.replaceChildren(stepper(), state.step === 1 ? step1() : state.step === 2 ? step2() : step3());
    window.scrollTo({ top: 0 });
  }

  function stepper() {
    const steps = ['会社のアドレスを入れる', '自社の機器を選ぶ', '結果と「すること」'];
    return h('ol', { class: 'stepper' }, steps.map((s, i) =>
      h('li', { class: i + 1 === state.step ? 'current' : i + 1 < state.step ? 'done' : '' }, h('span', { class: 'step-no' }, i + 1), s)));
  }

  const lines = (s) => String(s || '').split(/[\n,、\s]+/).map((x) => x.trim()).filter(Boolean);

  // -------------------------------------------------------------------
  // ステップ1：入力（VPN・ホームページ・メールのアドレスのうち、分かるもの）
  // -------------------------------------------------------------------
  const domainOf = (s) => String(s || '').trim().toLowerCase().split('@').pop().replace(/^[a-z]+:\/\//, '').split(/[/?#:]/)[0];
  const isFreeMail = (s) => ((state.info && state.info.freeMailDomains) || []).includes(domainOf(s));

  // 複数入れられる入力欄。value は改行区切りの文字（これまでの1つの欄と同じ形で扱える）
  function multiInput(id, placeholder, value, addLabel, max) {
    const list = h('div', { class: 'multi' });
    const add = h('button', { type: 'button', class: 'btn-ghost multi-add' }, `＋ ${addLabel}`);
    const inputs = () => [...list.querySelectorAll('input')];
    const refresh = () => {
      inputs().forEach((x, i) => { x.id = i === 0 ? id : `${id}-${i + 1}`; });
      list.querySelectorAll('.multi-remove').forEach((b) => { b.hidden = inputs().length === 1; });
      add.hidden = inputs().length >= max;
    };
    const row = (v) => {
      const input = h('input', { type: 'text', class: 'big-input', placeholder, value: v || '', autocomplete: 'off', spellcheck: 'false' });
      const remove = h('button', { type: 'button', class: 'btn-ghost multi-remove', 'aria-label': 'この欄を消す', title: 'この欄を消す' }, '×');
      const r = h('div', { class: 'multi-row' }, input, remove);
      remove.addEventListener('click', () => { r.remove(); refresh(); inputs()[0].focus(); });
      list.append(r);
      return input;
    };
    const initial = lines(value);
    (initial.length ? initial : ['']).slice(0, max).forEach(row);
    add.addEventListener('click', () => { row('').focus(); refresh(); });
    refresh();
    return {
      el: h('div', {}, list, add),
      firstId: id,
      get value() { return inputs().map((x) => x.value.trim()).filter(Boolean).join('\n'); },
      set value(v) { list.replaceChildren(); (lines(v).length ? lines(v) : ['']).slice(0, max).forEach(row); refresh(); },
    };
  }

  // 最初の説明の右側：侵入口の割合と、このツールの約束（画面の横幅を活かす）
  function heroSide() {
    const bar = (label, pct, cls) => h('div', { class: 'hero-bar' },
      h('div', { class: 'hero-bar-label' }, h('span', {}, label), h('b', {}, `${pct}%`)),
      h('div', { class: 'hero-bar-track' }, h('div', { class: `hero-bar-fill ${cls}` })));
    return h('aside', { class: 'hero-side' },
      h('p', { class: 'hero-side-title' }, 'ランサムウェアの侵入口'),
      bar('VPN 機器', '66.3', 'w663'),
      bar('リモートデスクトップ', '20.7', 'w207'),
      bar('その他', '13.0', 'w130'),
      h('p', { class: 'hero-side-src' }, '警察庁の調べ（令和7年・被害企業へのアンケート 92件）'),
      h('ul', { class: 'hero-promises' },
        h('li', {}, h('b', {}, '無料'), 'で使えます'),
        h('li', {}, '診断の結果や質問の答えは、', h('b', {}, '外に送りません')),
        h('li', {}, '機器に', h('b', {}, 'ログインや攻撃はしません')),
        h('li', {}, '脆弱性が見つかったら、', h('b', {}, '何をすればいいか'), 'と、', h('b', {}, '保守業者に送るメールの文'), 'までお伝えします')));
  }

  function step1() {
    const text = (id, placeholder, value) => h('input', { type: 'text', id, class: 'big-input', placeholder, value: value || '', autocomplete: 'off', spellcheck: 'false' });
    const hosts = multiInput('vpn', '例：vpn.example.co.jp', state.form.hosts, 'VPN の接続先をもう1つ入れる', 10);
    const sites = multiInput('site', '例：https://www.example.co.jp', state.form.sites, 'ホームページをもう1つ入れる', 10);
    const shops = multiInput('shop', '例：https://shop.example.co.jp/login', state.form.shops, 'ネットショップをもう1つ入れる', 3);
    const email = text('domain', '例：yamada@example.co.jp', state.form.domain);
    const ips = h('textarea', { rows: 2, placeholder: '例：203.0.113.10' }, state.form.ips);
    const more = h('textarea', { rows: 2, placeholder: '例：example-group.jp' }, state.form.domains);
    const admins = h('textarea', { rows: 2, placeholder: '例：https://shop.example.co.jp/admin/' }, state.form.admins);
    const freeNote = h('div');
    const moreBox = h('details', { class: 'more' });
    const progress = progressBox();
    const err = h('div');
    const btn = h('button', { type: 'button', class: 'btn-primary btn-large btn-wide' }, '会社の機器を探す');

    // Gmail などの無料メールだと、会社の機器は探せない → 別の入れ方を案内する
    const checkFree = () => {
      freeNote.replaceChildren(isFreeMail(email.value) ? h('div', { class: 'alert alert-warn' },
        h('b', {}, `「${domainOf(email.value)}」は Gmail などの無料のメールサービスなので、ここから会社の機器は探せません。`),
        h('br'), '「ホームページ」か「VPN の接続先」のアドレスを入れてください。') : '');
    };
    email.addEventListener('input', checkFree);

    async function run() {
      state.form = { domain: email.value, sites: sites.value, shops: shops.value, hosts: hosts.value, ips: ips.value, domains: more.value, admins: admins.value };
      err.replaceChildren();
      btn.disabled = true;
      const stop = onProgress((m) => progress.show(m));
      progress.show('準備しています');
      try {
        state.discovery = await call('discover', {
          domains: [email.value, ...lines(more.value)].filter((x) => x.trim()),
          sites: lines(sites.value),
          hosts: lines(hosts.value),
          // ホームページ・VPN のアドレスからも、会社のドメインを取り出して探す（メイン側で行う）
          ips: lines(ips.value),
          adminUrls: lines(admins.value),
          shops: lines(shops.value),
        });
        // 最初は何も選ばない（自社のものかを、人が確かめて選ぶ）
        state.selected = new Set();
        state.confirmed = false;
        state.step = 2;
        render();
      } catch (e) {
        err.replaceChildren(errorBox(e.message));
      } finally {
        stop();
        progress.hide();
        btn.disabled = false;
      }
    }
    btn.addEventListener('click', run);
    // Enter で探す（あとから増やした欄にも効くよう、まとめて受ける）
    for (const el of [hosts.el, sites.el, shops.el, email]) el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && !btn.disabled) run(); });
    setTimeout(checkFree, 0);

    moreBox.append(
      h('summary', {}, 'ほかにも分かるものがある場合（なくても大丈夫）'),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, '固定IPアドレス（インターネット上の機器の番号の住所）（1行に1つ）'), ips,
        h('span', { class: 'hint' }, 'インターネット回線の契約書に「固定IP」として書いてあります。名前のない機器も調べられます。')),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'ほかのドメイン（子会社・旧社名・別ブランドのメールアドレスの「@」の後ろ）'), more),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, '管理画面（お店や会社の人だけが使う設定画面）のアドレス（1行に1つ）'), admins,
        h('span', { class: 'hint' }, '診断のとき、このパソコンから開けてしまうかを1回だけ確かめます。このツールが管理画面を勝手に探しに行くことはしません。')));

    const field = (input, label, sub, hint, extra) => h('div', { class: 'start-field' },
      h('label', { for: input.id || input.firstId }, h('span', { class: 'field-label big' }, label), sub ? h('span', { class: 'field-sub' }, sub) : null),
      input.el || input, h('p', { class: 'hint' }, hint), extra);

    return h('div', {},
      h('div', { class: 'card hero' },
        h('h1', {}, '会社のシステムの脆弱性を洗い出します'),
        h('div', { class: 'hero-grid' },
        h('div', { class: 'hero-main' },
        h('p', { class: 'lead-strong' }, 'ハッキングの被害がニュースで相次いでいます。でもその多くは、セキュリティソフトを突破されたものではありません。'),
        h('p', {}, 'VPN（社外から会社のネットワークにつなぐ仕組み）の機器、リモートデスクトップ（パソコンを遠隔で操作する仕組み）、Webサイトの管理画面などに',
          h('b', {}, '脆弱性'), 'があり、そこを狙われています。警察庁の調べでは、ランサムウェア（会社のデータを人質にとる攻撃）の侵入口は、VPN 機器が 66.3%、リモートデスクトップが 20.7% でした（令和7年）。'),
        h('p', {}, 'このツールは、実際の被害で原因になったところを、外からの診断と質問で拾い出します。「危ないのは分かる。でも、何をすればいいのか分からない」という情報システム担当の方のために、見つかったら',
          h('b', {}, '「何をすればいいか」と「保守業者にそのまま送れる依頼文」'), 'まで示します。'),
        h('p', { class: 'hero-note' }, '※ 本ツールでは、自社Webサイト・アプリの設計や実装上の不備までは確認できません（専門業者による脆弱性診断が必要です）。')),
        heroSide())),

      h('div', { class: 'try-practice-box' },
      h('p', { class: 'try-practice' }, '試しに使ってみたいときは、架空の会社「テスト商事」で最後まで試せます。',
        h('button', { type: 'button', class: 'btn-small', onclick: () => {
          email.value = 'soumu@tesuto-shoji.test';
          shops.value = 'https://shop.tesuto-shoji.test/login';
          email.dispatchEvent(new Event('input'));
          email.focus();
        } }, 'テスト商事のアドレスを入れる'),
        h('span', { class: 'hint' }, 'このPCの中だけで動く作り物の会社です。外のインターネットには通信しません。'))),

      h('div', { class: 'card start-card' },
        h('h2', {}, 'まずは、会社のアドレスを入れてください'),
        h('div', { class: 'reason' },
          h('b', {}, 'なぜアドレスが必要？'),
          h('p', {}, 'VPN 機器やホームページなど、インターネットにつながっているものには、それぞれアドレス（インターネット上の名前や住所）があります。アドレスが分かると、会社のどの機器が外とつながっているかを、公開されている記録から調べられます。')),
        h('p', { class: 'start-any' }, h('b', {}, 'まずは、ホームページか会社のメールアドレスを入れてください。'),
          'そこから会社の名前（例：example.co.jp）を取り出し、同じ名前がついた機器（vpn.〜、shop.〜 など）をまとめて探します。分かるものを1つ入れるだけで始められ、多く入れるほど見つけられる機器が増えます。'),

        field(sites, 'ホームページのアドレス', '',
          'ブラウザの上の欄に出ている「https://〜」の部分です。ここから会社の名前を取り出して、同じ名前がついた機器もまとめて探します。サイトが複数あるときは「もう1つ入れる」で追加してください。'),
        field(email, '会社のメールアドレス', '',
          '「@」の後ろ（ドメイン＝インターネット上の会社の名前。例：example.co.jp）を使い、会社の名前がついた機器をまとめて探します。ホームページと名前が違うときは、両方入れてください。「@」より前は使いません。'),
        field(hosts, 'VPN の接続先アドレス', '分かる場合だけ（空欄でも大丈夫）',
          '社員が自宅や出張先から、会社の中のパソコンや共有フォルダを使うための「専用の入口」のアドレスです。攻撃でいちばん狙われやすい場所なので、分かれば入れてください。分からなければ空欄のままで大丈夫です（上のアドレスから見つかることもあります）。',
          h('details', { class: 'q-howto' }, h('summary', {}, 'VPN って？　社内ネットワークやサイボウズとの違い'),
            h('dl', { class: 'vpn-terms' },
              h('dt', {}, '社内ネットワーク（社内LAN）'),
              h('dd', {}, '会社の中のパソコン・プリンター・共有フォルダをつなぐネットワークです。社外からは直接入れません。アドレスを入れる必要はありません。'),
              h('dt', {}, 'VPN'),
              h('dd', {}, '社外から、その社内ネットワークに入るための入口です。使っている会社では、社外で仕事をするときに FortiClient などのソフトを開いて「VPN に接続」してから、社内の共有フォルダなどを使います。'),
              h('dt', {}, 'サイボウズ・Microsoft 365・Google Workspace など'),
              h('dd', {}, 'ブラウザでどこからでも開けるクラウドのサービスで、サービス会社の設備です。ここには入れないでください。サイボウズなどを自社のサーバーに置いて、社外から使っている場合は、そのアドレスを入れてください。')),
            h('p', {}, h('b', {}, '見分け方：'), '社外のパソコンで、何もせずにブラウザで開ける → クラウドのサービスです。「VPN に接続」してからでないと開けない → 社内ネットワークのものです（そのとき接続する先が、VPN のアドレスです）。')),
          h('details', { class: 'q-howto' }, h('summary', {}, 'VPN のアドレスを入れても大丈夫？'),
            h('ul', {},
              h('li', {}, '入れたアドレスは、このパソコンの外には送りません。公開記録への問い合わせに送るのは、会社のドメイン（例：example.co.jp）だけです。'),
              h('li', {}, 'VPN のアドレスは、証明書の公開記録などから誰でも調べられることが多く、攻撃者も同じ方法で探しています。このツールは、攻撃者より先に自分で弱点を見つけるためのものです。'))),
          h('details', { class: 'q-howto' }, h('summary', {}, 'VPN のアドレスの調べ方'), h('ol', {},
            h('li', {}, 'VPN のソフト（FortiClient、Cisco など）を使っている場合：ソフトを開き、「接続先」「サーバー」「リモートゲートウェイ」などの欄を見る'),
            h('li', {}, 'Windows の VPN 機能を使っている場合：「設定」→「ネットワークとインターネット」→「VPN」で、使っている VPN の詳細を開き、「サーバー名またはアドレス」を見る'),
            h('li', {}, '分からない場合：保守業者に「VPN の接続先のアドレスを教えてください」と聞く')))),
        field(shops, 'ネットショップのログイン画面のアドレス', 'ネットショップがある会社だけ',
          'お客さんが会員としてログインする画面を開き、ブラウザの上の欄に出ている「https://〜」を入れてください。ログイン画面の守りも確認し、ネットショップ向けの質問を出します（ログインはしません）。会員ログインがないショップは、上の「ホームページのアドレス」に入れてください。',
          h('p', { class: 'hint' }, 'BASE や Shopify など、他社のサービスで作ったショップは、サーバーがその会社のものです。診断してよいか、先に利用規約を確かめるか、提供元に聞いてください。')),
        freeNote,
        moreBox,
        btn, progress.el, err,

        h('div', { class: 'alert alert-danger own-only' },
          h('b', {}, '必ず、自社のアドレスを入れてください。'),
          h('p', {}, 'ほかの会社の機器を許可なく診断すると、不正アクセス禁止法違反や業務妨害などの', h('b', {}, '犯罪に問われるおそれがあります。')),
          h('p', {}, 'このあとの「会社の機器を探す」では、公開されている記録などを調べるだけで、見つかった機器には接続しません。機器に接続するのは、次の画面で機器を選び、「診断する」を押したあとです。')),
        h('div', { class: 'notice' },
          h('b', {}, '「会社の機器を探す」を押すと、次の公開サービスに問い合わせます'),
          h('ul', {},
            h('li', {}, h('b', {}, 'crt.sh / Cert Spotter'), '（Webサイトの証明書＝身分証明書 の公開記録）… 入れたアドレスから取り出した、会社のドメイン（例：example.co.jp）だけを送ります。会社の名前がついた機器（vpn.〜、shop.〜 など）が分かります。'),
            h('li', {}, h('b', {}, 'Shodan InternetDB'), '（インターネットの公開調査データ）… 見つかった機器のIPアドレスを送ります。それぞれの機器に、外からつながる入口があるかが分かります。')),
          h('p', {}, '診断の結果や質問の回答は、どこにも送りません。'))));
  }

  // -------------------------------------------------------------------
  // ステップ2：見つかった機器の確認と選択
  // -------------------------------------------------------------------
  // 名前と、見えている入口（ポート）から「何の機器か」を推測する（あくまで目安）
  function guessRole(name, idb, products) {
    if (products && products.length) return products.map((p) => p.name).join('、');
    const n = String(name).split('.')[0];
    const ports = (idb && idb.ports) || [];
    if (/^(dev|develop|stg|stage|staging|test|tst|qa|uat|demo|sandbox|old|legacy|beta|preview|kensho)\d*$|-(dev|stg|test|old)$/.test(n)) return 'テスト用・検証用・古い環境';
    if (/vpn|hoshu|remote-access|sslvpn/.test(n)) return 'VPN（社外から会社につなぐ機器）';
    if (ports.includes(3389)) return 'リモートデスクトップ（遠隔操作）のパソコン';
    if (ports.includes(445) || /nas|file/.test(n)) return 'ファイル共有（NAS など）';
    if (ports.some((p) => [3306, 1433, 5432, 1521, 27017].includes(p)) || /^db/.test(n)) return 'データベース（データの保管庫）';
    if (ports.some((p) => [25, 110, 143, 587, 993, 995].includes(p)) || /^(mail|smtp|pop|imap)/.test(n)) return 'メールサーバ';
    if (ports.includes(23) || /router|rt|gw/.test(n)) return 'ルーターなどのネットワーク機器';
    if (/shop|store|ec/.test(n)) return 'ネットショップ';
    if (/^api/.test(n)) return 'アプリ用のサーバ';
    if (/^app/.test(n)) return 'アプリの紹介ページ';
    if (n === 'www' || String(name).split('.').length <= 3 && !/\d/.test(n)) return 'ホームページ・Webサイト';
    if (ports.some((p) => [80, 443, 8080, 8443].includes(p))) return 'Webサイト・Webサービス';
    return '不明';
  }

  function step2() {
    const d = state.discovery;
    const usable = d.hosts.filter((x) => x.ip && !x.private && !x.hidden);
    const max = state.info ? state.info.limits.MAX_TARGETS : 20;

    const countEls = [h('span', { class: 'small' }), h('span', { class: 'small' })]; // 一覧の上と下
    const scanBtn = h('button', { type: 'button', class: 'btn-primary btn-large' });
    const confirm = h('input', { type: 'checkbox', checked: state.confirmed });
    const progress = progressBox();
    const err = h('div');

    function refresh() {
      const n = state.selected.size;
      // 1台あたり最大10回・1秒以上あけて通信し、4台ずつ同時に進める → 1台15秒ほどで見積もる
      const minutes = Math.max(1, Math.ceil((n * 15) / 4 / 60));
      for (const el of countEls) el.textContent = n ? `${n}件を選んでいます（目安：${minutes}分ほど）` : '';
      scanBtn.textContent = n ? `診断する（${n}件）` : '診断する機器を選んでください';
      scanBtn.disabled = !(n > 0 && n <= max && state.confirmed);
    }
    confirm.addEventListener('change', () => { state.confirmed = confirm.checked; refresh(); });

    const sameIp = (x) => usable.filter((y) => y !== x && y.ip === x.ip).map((y) => y.name);
    const rows = usable.map((x) => {
      const cb = h('input', { type: 'checkbox', checked: state.selected.has(x.name), 'aria-label': `${x.name} を選ぶ` });
      cb.addEventListener('change', () => { if (cb.checked) state.selected.add(x.name); else state.selected.delete(x.name); refresh(); });
      return h('tr', { class: `${state.selected.has(x.name) ? 'selected' : ''} ${x.otherService ? 'other-company' : ''}` },
        h('td', { class: 'check' }, cb),
        h('td', {}, h('div', { class: 'host' }, x.name), h('div', { class: 'muted small mono' }, x.ip)),
        h('td', { class: 'small' }, x.shop ? 'ネットショップ' : guessRole(x.name, x.internetdb)),
        h('td', { class: 'small' },
          x.otherService ? h('span', { class: 'tag tag-other' }, `他社のサービス（${x.otherService}）`) : null,
          x.shop ? h('span', { class: 'tag' }, 'ログイン画面も確認') : null,
          x.forgotten ? h('span', { class: 'tag tag-warn' }, `テスト用・古い機器の名前（「${x.forgotten}」）：診断をおすすめ`) : null,
          x.adminUrls ? h('span', { class: 'tag' }, '管理画面も確認') : null,
          sameIp(x).length ? h('div', { class: 'muted' }, `同じ住所：${sameIp(x).slice(0, 2).join('、')}${sameIp(x).length > 2 ? ' ほか' : ''}`) : null));
    });
    // 「まとめて選ぶ」では、他社のサービスを指しているもの（入力したネットショップなど）は選ばない
    // 選び直したあとも、見ていた場所のまま（一覧の下のボタンを押しても、上に戻らない）
    const redrawHere = () => { const y = window.scrollY; render(); window.scrollTo({ top: y }); };
    const toolbar = (countEl) => {
      const selectAll = h('button', { type: 'button', class: 'btn' }, '自社の機器をまとめて選ぶ');
      selectAll.addEventListener('click', () => { usable.filter((x) => !x.otherService).slice(0, max).forEach((x) => state.selected.add(x.name)); redrawHere(); });
      const clearAll = h('button', { type: 'button', class: 'btn-small' }, '選択をすべて外す');
      clearAll.addEventListener('click', () => { state.selected.clear(); redrawHere(); });
      return h('div', { class: 'toolbar' }, selectAll, clearAll, countEl);
    };
    const back = h('button', { type: 'button', class: 'btn-ghost' }, '← 入力に戻る');
    back.addEventListener('click', () => { state.step = 1; render(); });

    scanBtn.addEventListener('click', async () => {
      err.replaceChildren();
      scanBtn.disabled = true;
      const stop = onProgress((m) => progress.show(m));
      progress.show('診断を始めます');
      try {
        state.results = await call('checkEntrances', { discoveryId: d.id, names: [...state.selected], confirmed: state.confirmed });
        state.versionFindings = {};
        state.openDevices.clear();
        state.step = 3;
        render();
      } catch (e) {
        err.replaceChildren(errorBox(e.message));
        refresh();
      } finally {
        stop();
        progress.hide();
      }
    });
    refresh();

    const legend = h('div', { class: 'legend' },
      h('b', {}, '一覧の印の意味'),
      h('dl', {},
        usable.some((x) => x.otherService) ? [
          h('dt', {}, h('span', { class: 'tag tag-other' }, '他社のサービス')),
          h('dd', {}, '入力したアドレスが、Shopify やサイボウズなどのサービス会社の設備を指しています（名前の登録で確かめました）。診断してよいかは、そのサービスの利用規約で確かめてください。「まとめて選ぶ」では選びません。')] : null,
        h('dt', {}, h('span', { class: 'tag tag-warn' }, 'テスト用・古い機器の名前')),
        h('dd', {}, '名前に「test（テスト）」「stg（本番前の確認用）」「dev（開発用）」「old（古い）」などの言葉が入っています。こうした機器は作ったまま忘れられ、守りが甘いまま攻撃の入口になることがよくあります。自社のものなら必ず診断してください（「まとめて選ぶ」でも選ばれます）。'),
        h('dt', {}, '同じ住所'),
        h('dd', {}, '1台の機器に、いくつも名前がついているものです。')));

    return h('div', {},
      h('div', { class: 'card' },
        h('h2', {}, '診断する機器を選んでください'),
        h('div', { class: 'todo-box todo-main' },
          h('p', {}, h('b', {}, `下の一覧（${usable.length}件）から、自社で使っているもの（自社が契約しているものを含む）にチェックを入れて、いちばん下の「診断する」を押してください。`), 'チェックを入れた機器の弱点を、このあと調べます。'),
          h('p', {}, '迷ったら「自社の機器をまとめて選ぶ」を押してください。まとめてチェックが入ります。一覧の中に、自社と関係のない名前があれば外してください。'),
          h('p', { class: 'muted small' }, 'まだ、これらの機器には接続していません。公開記録と入力されたアドレスから見つけただけです。'),
          h('p', { class: 'muted small' }, '電子カルテ・販売管理・勤怠などの社内システムは、ここには出てきません。社内専用で、インターネット上の公開記録がないためです（それが普通で、よい状態です）。ここに出るのは、インターネット側から見える入口だけです。')),
        d.notes.length ? h('div', { class: 'alert alert-warn' }, h('ul', {}, d.notes.map((n) => h('li', {}, n)))) : null,
        legend,
        toolbar(countEls[0]),
        h('div', { class: 'table-wrap' }, h('table', { class: 'hosts' },
          h('thead', {}, h('tr', {}, h('th', {}, '診断する'), h('th', {}, '名前と住所（IPアドレス）'), h('th', {}, '何の機器か（推定）'), h('th', {}, 'メモ'))),
          h('tbody', {}, rows))),
        toolbar(countEls[1]),
        networkGuide(),
),

      h('div', { class: 'card confirm-card' },
        h('h2', {}, '診断の前に（確認）'),
        h('p', {}, '選んだ機器にだけ、ホームページを見るのと同じ程度の通信をします（1台あたり最大10回、1秒以上あけて）。ログインや攻撃はしません。'),
        h('label', { class: 'confirm' }, confirm,
          h('span', {}, h('b', {}, '選んだ機器は、自社（または自社が契約している）ものです。'),
            h('br'), h('span', { class: 'small' }, 'ほかの会社の機器を調べると、法律に触れるおそれがあります。'))),
        progress.el, err,
        h('div', { class: 'actions' }, back, scanBtn)));
  }

  // -------------------------------------------------------------------
  // ステップ3：結果
  // -------------------------------------------------------------------
  // 全部の結果を { finding, where } の一覧にする（質問コーナーの答えも含める）
  // ネットショップの質問は、ログイン画面のアドレスを入れた会社だけに出す（入れ直して消したら、答えも結果に含めない）
  const hasShop = () => !!state.form.shops.trim();
  const activeQuestions = () => QUESTIONS.filter((q) => q.group !== 'shop' || hasShop());

  function allEntries() {
    const out = [];
    for (const r of state.results.results) {
      const replaced = new Set();
      for (const p of r.products) {
        if (state.versionFindings[`${r.name}|${p.id}`]) replaced.add(p.name);
      }
      for (const f of r.findings) {
        const isVersionItem = [...replaced].some((name) => f.title === `${name} のバージョン` || f.title === `${name} の脆弱性`);
        if (!isVersionItem) out.push({ finding: f, where: r.name });
      }
      for (const p of r.products) {
        for (const f of state.versionFindings[`${r.name}|${p.id}`] || []) out.push({ finding: f, where: r.name });
      }
    }
    for (const [key, list] of Object.entries(state.versionFindings)) {
      if (key.startsWith('手入力|')) for (const f of list) out.push({ finding: f, where: '手入力の機器' });
    }
    for (const q of activeQuestions()) {
      const f = questionFinding(q, state.answers[q.id]);
      if (f) out.push({ finding: f, where: '質問' });
    }
    return out;
  }

  // 質問1つの答え → 結果（mailWhat はメールに書く「見つかったこと」）
  function questionFinding(q, a) {
    if (!a) return null;
    const base = { title: q.title, why: q.why, ask: q.ask };
    if (q.count) {
      // 数える形：「確認していない」は「ある」と同じ扱い（確かめるまでは、抜けがあるものとして考える）
      if (a === 'yes') return { level: 'self', title: q.title, what: '「0件を確認した」と回答されました（回答のため、確認済みには数えていません）。' };
      if (a === 'no') return { ...base, level: q.noLevel, what: `「${q.count.no}」と回答されました。`, todo: q.todo, mailWhat: `社内で確認したところ、「${q.title}」について、${q.count.no.replace(/ある$/, 'あること')}が分かりました。` };
      return { ...base, level: q.noLevel, what: '「確認していない」と回答されました。確かめるまでは、抜けがあるものとして扱います。',
        todo: `まず一覧を出して数えてください（「確かめ方」を参照）。そのうえで：${q.todo}`, mailWhat: `「${q.title}」について、社内ではまだ確認できていません。` };
    }
    if (a === 'yes') return { level: 'self', title: q.title, what: '「している」と回答されました（回答のため、確認済みには数えていません）。' };
    if (a === 'partial') return { ...base, level: 'warn', what: '「一部だけ」と回答されました。残っている分が弱点になります。', todo: `残りの分も対応してください：${q.todo}`, mailWhat: `社内で確認したところ、「${q.title}」が一部しかできていませんでした。` };
    if (a === 'no') return { ...base, level: q.noLevel, what: '「していない」と回答されました。', todo: q.todo, mailWhat: `社内で確認したところ、「${q.title}」ができていませんでした。` };
    return { ...base, level: 'warn', what: '「わからない」と回答されました。', todo: `${q.askTo || '保守業者'}に確認してください。対策がなければ：${q.todo}`, mailWhat: `「${q.title}」ができているかどうか、社内では分かりませんでした。状況を教えてください。` };
  }

  function step3() {
    const wrap = h('div');
    const draw = () => {
      const entries = allEntries();
      const findings = entries.map((e) => e.finding);
      const asks = entries.filter((e) => (e.finding.level === 'danger' || e.finding.level === 'warn') && e.finding.ask)
        .sort((a, b) => LEVEL[a.finding.level].order - LEVEL[b.finding.level].order)
        .map((e, i) => `${i + 1}. ${e.finding.level === 'danger' ? '【至急】' : ''}${e.finding.ask}`);

      // 依頼のメールに、対象の機器の名前と住所（IPアドレス）を書けるように付けておく
      const ipOf = new Map(state.results.results.map((r) => [r.name, r.ip]));
      const askEntries = entries.filter((e) => (e.finding.level === 'danger' || e.finding.level === 'warn') && e.finding.ask)
        .sort((a, b) => LEVEL[a.finding.level].order - LEVEL[b.finding.level].order)
        .map((e) => (ipOf.has(e.where) ? { ...e, finding: { ...e.finding, host: e.where, ip: ipOf.get(e.where) } } : e));
      const savePdf = h('button', { type: 'button', class: 'btn' }, window.Api.isApp ? '報告書を保存（PDF）' : '報告書を保存（HTML）');
      savePdf.addEventListener('click', () => saveReport(entries, asks, window.Api.isApp ? 'pdf' : 'html'));
      const restart = h('button', { type: 'button', class: 'btn-ghost' }, '最初からやり直す');
      restart.addEventListener('click', () => { state.step = 1; state.results = null; state.answers = {}; state.howtoOpen.clear(); state.planChecks.clear(); render(); });

      wrap.replaceChildren(...[
        h('div', { class: 'card' },
          h('h2', {}, '診断結果'),
          summaryBar(findings),
          h('p', { class: 'muted small' }, `診断日時：${jpDateTime(state.results.checkedAt)}　対象：${state.results.results.map((r) => r.name).join('、')}`),
          askEntries.length
            ? h('div', { class: 'request-box' },
              h('h3', {}, '保守業者に対応を頼む'),
              h('p', {}, `見つかった問題のうち、保守業者や制作会社に頼むもの ${askEntries.length}件を、1通のメールにまとめました。対象・見つかったこと・お願いしたいこと・理由が書いてあります。`),
              window.UI.mailBox(requestMail(askEntries), 'メールの文', '依頼のメールをコピー', 'btn-primary'))
            : h('p', { class: 'muted' }, '保守業者に頼む必要がある問題は、見つかりませんでした。'),
          h('div', { class: 'actions left' }, savePdf, restart)),
        deviceSummary(entries),
        shopNoteCard(),
        notSelectedCard(),
        answerCard(entries),
        vendorCard(),
        questionCorner(draw),
        statusCard(entries, asks),
        window.Plan.card(state.planChecks),
        window.UI.helpCard(),
        limitsNote(),
      ].filter(Boolean));
    };
    draw();
    return wrap;
  }

  // -------------------------------------------------------------------
  // 機器ごとの結果：1枚のカードに、ひとことの判定。クリックすると詳細と「すること」が開く
  // -------------------------------------------------------------------
  function deviceSummary(entries) {
    const order = { danger: 0, warn: 1, self: 2, ok: 3 };
    const devices = state.results.results.map((r) => {
      const mine = entries.filter((e) => e.where === r.name).map((e) => e.finding);
      const worst = mine.filter((f) => f.level !== 'ok').sort((a, b) => order[a.level] - order[b.level] || (a.priority || 5) - (b.priority || 5))[0];
      return { r, mine, worst, level: worst ? worst.level : 'ok' };
    }).sort((a, b) => order[a.level] - order[b.level]);

    return h('div', { class: 'card' },
      h('h2', {}, '機器ごとの結果'),
      h('p', {}, h('b', {}, '機器をクリックすると、くわしい説明と「すること」が開きます。'), '赤いものから順に見てください。'),
      h('p', { class: 'muted small' }, '名前ごとに表示しています。「同じ住所」と書かれたものは、同じ機器を表していることがあります。「何の機器か」は推定です。'),
      networkGuide(),
      devices.map(deviceCard));
  }

  function deviceCard({ r, mine, worst, level }) {
    const role = r.isShop ? 'ネットショップ' : guessRole(r.name, { ports: r.visiblePorts.map((v) => v.port) });
    const problems = mine.filter((f) => f.level === 'danger' || f.level === 'warn');
    const same = state.results.results.filter((x) => x !== r && x.ip === r.ip).map((x) => x.name);
    const label = { danger: '危険（すぐ対応）', warn: '確かめてください', self: '回答のみ', ok: '問題なし（確認した範囲）' }[level];

    const lines = [];
    for (const p of r.products) {
      const vf = mine.find((f) => f.title === `${p.name} の脆弱性` || f.title === `${p.name} のバージョン`);
      const input = state.versionFindings[`${r.name}|${p.id}`];
      const v = (input && (/（([^）]+)）/.exec(input[0].what) || [])[1]) || p.version;
      const ver = `${input ? '入力された' : 'この'}バージョン${v ? `（${v}）` : ''}`;
      let text;
      if (!vf || vf.title.endsWith('のバージョン')) text = 'バージョン（機器の中のソフトの版）が、外からは分かりません。下の「質問コーナー」で、管理画面に出ているバージョンを入れてください。';
      else if (vf.level === 'danger') text = `${ver}には、実際に悪用されている弱点があります。すぐに更新してください（古い機種で更新できない場合は、機器の交換を検討してください）。`;
      else if (vf.level === 'ok') text = `${ver}は、実際に悪用された弱点には当てはまりません。`;
      else text = vf.what;
      lines.push(h('p', {}, h('b', {}, p.name), ' を使っているようです。', text));
    }
    // 製品の脆弱性・バージョンは上の文で伝えたので、それ以外の問題を短く並べる（赤が先、3つまで）
    const rest = problems
      .filter((f) => !r.products.some((p) => f.title === `${p.name} の脆弱性` || f.title === `${p.name} のバージョン`))
      .sort((a, b) => LEVEL[a.level].order - LEVEL[b.level].order || (a.priority || 5) - (b.priority || 5));
    const points = new Map(); // 短い文 → 色（同じ文は1つにまとめる）
    for (const f of rest) {
      const text = f.short || (f.title.includes('インターネットからつながります') ? f.title : f.what);
      if (!points.has(text)) points.set(text, f.level);
    }
    if (points.size) {
      lines.push(h('ul', { class: 'device-points' },
        [...points].slice(0, 3).map(([text, lv]) => h('li', { class: `point-${lv}` }, text)),
        points.size > 3 ? h('li', { class: 'point-more' }, `ほか ${points.size - 3}件`) : null));
    }
    if (!worst && !r.products.length) lines.push(h('p', {}, '確認した範囲では、問題は見つかりませんでした。'));

    const el = h('details', { class: `device device-${level}`, open: state.openDevices.has(r.name) },
      h('summary', {},
        h('div', { class: 'device-head' }, h('span', { class: `badge badge-${level}` }, label), h('b', { class: 'device-name' }, r.name), h('span', { class: 'muted small' }, `（${role}）`),
          same.length ? h('span', { class: 'tag' }, `同じ住所：${same.slice(0, 2).join('、')}${same.length > 2 ? ' ほか' : ''}`) : null),
        lines,
        h('span', { class: 'device-more' },
          h('span', { class: 'when-closed' }, problems.length ? `クリックして詳細と「すること」を見る（${problems.length}件）` : 'クリックして詳細を見る'),
          h('span', { class: 'when-open' }, 'クリックして詳細を閉じる'))),
      h('div', { class: 'device-body' }, findingGroups(mine.map((finding) => ({ finding: { ...finding, host: r.name, ip: r.ip } }))), hostDetail(r)));
    el.addEventListener('toggle', () => { if (el.open) state.openDevices.add(r.name); else state.openDevices.delete(r.name); });
    return el;
  }

  // 質問の答え・手入力のバージョンから分かったこと（どの機器のものでもないもの）
  // -------------------------------------------------------------------
  // 現状のまとめ：上司・保守業者・相談先に、そのまま送れる・印刷できる
  // -------------------------------------------------------------------
  function statusText(entries) {
    const by = (lv) => entries.filter((e) => e.finding.level === lv);
    const line = (e, i) => {
      const f = e.finding;
      const where = e.where === '質問' ? '社内の確認' : e.where;
      return `${i + 1}. ${f.title}（${where}）\n   見つかったこと：${f.mailWhat || f.what}\n   すること：${f.todo || '詳しくは報告書を参照'}`;
    };
    const danger = by('danger');
    const warn = by('warn');
    const self = by('self');
    const unanswered = activeQuestions().filter((q) => (q.tier || 'basic') === 'basic' && !state.answers[q.id]);
    return [
      '件名：社内のシステム点検の結果と、対応のお願い',
      '',
      '「脆弱性チェッカー」という無料のソフト（会社のシステムの弱点を、インターネット側からの点検と質問で洗い出すもの）を使い、社内のシステムを点検しました。結果をお知らせします。',
      '',
      `■ 点検した日：${jpDateTime(state.results.checkedAt)}`,
      `■ 点検した機器：${state.results.results.length}台（${state.results.results.map((r) => r.name).join('、')}）`,
      `■ 結果：今すぐ対応 ${danger.length}件／要確認 ${warn.length}件／問題なし ${by('ok').length}件（このソフトで確かめられた範囲）`,
      '',
      '■ 今すぐ対応が必要なこと',
      ...(danger.length ? danger.map(line) : ['（ありません）']),
      '',
      '■ 確認・対応が必要なこと',
      ...(warn.length ? warn.map(line) : ['（ありません）']),
      '',
      ...(self.length ? ['■ 「している」と回答した対策（社内の回答のため、点検では確かめていません）', ...self.map((e) => `・${e.finding.title}`), ''] : []),
      ...(unanswered.length ? ['■ まだ答えていない質問', ...unanswered.map((q) => `・${q.title}`), ''] : []),
      '■ このソフトでは分からないこと',
      '・自社のWebサイト・アプリの作りの欠陥（専門の会社の脆弱性診断が必要です）',
      '・委託先が管理している設備の脆弱性、まだ修正版が出ていない脆弱性（ゼロデイ）、すでに入られているかどうか',
      '',
      '対応の進め方について、ご相談させてください。保守業者に頼む項目は、それぞれの依頼のメールも用意しています。',
      '',
      '（会社名・部署名・氏名）',
    ].join('\n');
  }

  function statusCard(entries, asks) {
    const unanswered = activeQuestions().filter((q) => (q.tier || 'basic') === 'basic' && !state.answers[q.id]).length;
    const text = statusText(entries);
    const copy = h('button', { type: 'button', class: 'btn-primary' }, '現状とお願いの文をコピー');
    copy.addEventListener('click', () => copyText(text, copy));
    const pdf = h('button', { type: 'button', class: 'btn' }, window.Api.isApp ? '報告書を保存（PDF・印刷用）' : '報告書を保存（HTML・印刷用）');
    pdf.addEventListener('click', () => saveReport(entries, asks, window.Api.isApp ? 'pdf' : 'html'));
    return h('div', { class: 'card status-card' },
      h('h2', {}, '結果をまとめて伝える'),
      h('p', {}, '上司・保守業者・相談先などに、今の状態と「何をすればいいか」をまとめて伝えるための文です。メールに貼り付けるか、報告書を印刷して渡してください。'),
      unanswered ? h('p', { class: 'alert alert-warn' }, `「まず答えてほしい質問」に、まだ答えていないものが ${unanswered}問あります。答えてからコピーすると、より正確に伝わります（答えていない質問も、文の中に書かれます）。`) : null,
      h('div', { class: 'actions left' }, copy, pdf),
      h('details', { class: 'mail-preview' }, h('summary', {}, 'コピーされる文を見る'), h('pre', {}, text)),
      h('p', { class: 'muted small' }, '自分たちだけで対応が難しいときは、保守業者のほか、下の「不正アクセスかも、と思ったら」にある相談先（IPA の相談窓口など）にも相談できます。'));
  }

  // 委託先（お客さんのデータを預けている会社）にも点検をお願いする
  function vendorCard() {
    const ex = (text, src) => h('li', {}, text, ' ', h('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer' }, `出典：${src.source}（${src.date}）`));
    return h('div', { class: 'card vendor-card' },
      h('h2', {}, '委託先にも点検をお願いする'),
      h('p', {}, 'お客さんのデータを預けている会社（メール配信・問い合わせ管理・発送・クラウドのサービスなど）が入られると、', h('b', {}, '自社に落ち度がなくても、お客さんの情報が漏れます。'),
        '委託先の設備は、自社で勝手に診断できません（他社の設備を調べると、法律に触れるおそれがあります）。委託先に、点検と安全対策の確認をお願いしてください。'),
      h('div', { class: 'example' }, h('b', {}, '実際にあった例'),
        h('ul', {},
          ex('メール配信サービス「アララ メッセージ」への不正アクセスで、サービスを利用していた多くの企業の顧客メールアドレスが持ち出されました。', { url: 'https://corp.infomart.co.jp/news/20261104_6211/', source: 'インフォマート', date: '2026年11月4日 利用企業の公表' }),
          ex('アスクルでは、業務委託先に渡していた管理者アカウントの一部に、例外的に多要素認証を適用しておらず、そのIDとパスワードが漏れて不正に使われました。', { url: 'https://pdf.irpocket.com/C0032/PDLX/O3bg/N4O3.pdf', source: 'アスクル（第13報）', date: '2025年12月12日 公表' }))),
      h('p', {}, h('b', {}, '送り先：'), 'お客さんのデータを預けている会社ごとに送ってください。どこに預けているか分からないときは、請求書や契約書から、メール配信・問い合わせ管理・発送・会計・クラウド保存などのサービスを書き出してください。'),
      window.UI.mailBox(VENDOR_TEXT, '委託先へのメールの文', '委託先へのメールをコピー', 'btn'));
  }

  function answerCard(entries) {
    const names = new Set(state.results.results.map((r) => r.name));
    const rest = entries.filter((e) => !names.has(e.where));
    if (!rest.length) return null;
    return h('div', { class: 'card' }, h('h2', {}, '質問の答えから分かったこと'), findingGroups(rest));
  }

  // 診断に選ばなかった機器のうち、公開データだけでも危ない入口が分かるもの（黙って見落とさない）
  function notSelectedDangers() {
    const rules = window.PORT_LEVELS || {};
    const done = new Set(state.results.results.map((r) => r.name));
    return state.discovery.hosts.filter((x) => x.ip && !x.private && !x.hidden && !done.has(x.name) && x.internetdb)
      .map((x) => ({ name: x.name, ports: x.internetdb.ports.filter((p) => rules[p] && rules[p].level === 'danger') }))
      .filter((x) => x.ports.length)
      .map((x) => ({ name: x.name, text: x.ports.map((p) => `${rules[p].name}（${p}番）`).join('、') }));
  }

  // 入力したのに、ログイン画面を確認していないネットショップ（選ばなかった・アドレスが見つからない）
  function shopsNotChecked() {
    const done = new Set(state.results.results.map((r) => r.name));
    return state.discovery.hosts.filter((x) => x.shop && !done.has(x.name))
      .map((x) => ({ name: x.name, text: !x.ip ? '住所（IPアドレス）が見つからないため、ログイン画面を確認していません' : x.private ? '社内用の住所のため、ログイン画面を確認していません' : '選ばれなかったため、ログイン画面を確認していません' }));
  }

  function shopNoteCard() {
    const list = shopsNotChecked();
    if (!list.length) return null;
    const back = h('button', { type: 'button', class: 'btn' }, '機器を選び直す');
    back.addEventListener('click', () => { state.step = 2; render(); });
    return h('div', { class: 'card' },
      h('h2', {}, 'まだ確認していないネットショップがあります'),
      h('ul', {}, list.map((x) => h('li', {}, h('b', {}, x.name), `：${x.text}`))),
      h('p', {}, '自社のショップで、利用規約でも診断が認められているときだけ、選び直して診断してください。住所が見つからない場合は、アドレスを確かめてください。'),
      h('div', { class: 'actions left' }, back));
  }

  function notSelectedCard() {
    const list = notSelectedDangers();
    if (!list.length) return null;
    const back = h('button', { type: 'button', class: 'btn' }, '機器を選び直す');
    back.addEventListener('click', () => { state.step = 2; render(); });
    return h('div', { class: 'card' },
      h('h2', {}, '診断していない機器にも、確かめてほしいものがあります'),
      h('p', {}, '公開データの記録では、次の入口にもインターネットからつながります。上の件数には入っていません。'),
      h('ul', {}, list.map((x) => h('li', {}, h('b', {}, x.name), `：${x.text}`))),
      h('p', {}, '自社のものなら、選び直して診断してください。他社が管理しているものなら診断せず、その会社に確認してください。'),
      h('div', { class: 'actions left' }, back));
  }

  // 今回の診断で分かっていることを、質問の「調べ方」に添える
  function foundFor(id) {
    if (id === 'remote') {
      const names = { 23: 'Telnet', 3389: 'リモートデスクトップ', 5900: '画面共有（VNC）' };
      const list = [];
      for (const r of state.results.results) {
        const hit = r.visiblePorts.filter((v) => names[v.port]).map((v) => names[v.port]);
        if (hit.length) list.push(`${r.name}：${hit.join('、')}`);
      }
      return list.length
        ? { title: '今回の診断で、インターネットからつながると分かった遠隔接続', list }
        : { title: '今回の診断では、インターネットからつながる遠隔接続は見つかっていません（社内だけの設定は、下の方法で確かめてください）', list: [] };
    }
    if (id === 'oldsite') {
      const list = ((state.discovery && state.discovery.hosts) || [])
        .filter((x) => x.ip && (x.forgotten || guessRole(x.name, x.internetdb) === 'テスト用・検証用・古い環境'))
        .map((x) => x.name);
      return list.length ? { title: '名前から見て、古い・テスト用かもしれないもの（今も必要か確かめてください）', list } : null;
    }
    return null;
  }

  // 質問コーナー（バージョン入力 ＋ 外から分からない対策の質問）
  function questionCorner(redraw) {
    const products = state.info ? state.info.products : [];
    const versionRows = [];
    for (const r of state.results.results) {
      for (const p of r.products) versionRows.push(versionRow(r.name, p, redraw));
    }
    versionRows.push(manualVersionRow(products, redraw));

    const own = state.form.domain && !isFreeMail(state.form.domain) ? domainOf(state.form.domain) : '自社のドメイン';
    const card = (q) => window.UI.questionCard({
      ...q,
      howto: (HOWTO[q.id] || []).map((s) => s.replace('{domain}', own)),
      found: foundFor(q.id),
      result: (() => { const f = questionFinding(q, state.answers[q.id]); return f && f.level !== 'self' ? f : null; })(),
      howtoOpen: state.howtoOpen.has(q.id),
      onHowtoToggle: (open) => { if (open) state.howtoOpen.add(q.id); else state.howtoOpen.delete(q.id); },
    }, state.answers[q.id], (value) => {
      // 答えると上の結果が増えて画面がずれるので、押した質問が同じ位置に見えるように戻す
      const find = () => root.querySelector(`input[name="q-${q.id}"][value="${value}"]`);
      const before = find().closest('fieldset').getBoundingClientRect().top;
      state.answers[q.id] = value;
      redraw();
      const input = find();
      window.scrollBy({ top: input.closest('fieldset').getBoundingClientRect().top - before, behavior: 'instant' });
      input.focus({ preventScroll: true });
    });
    // まず答えてほしい質問（basic）と、できれば答えてほしい質問（extra）に分ける
    const pick = (group, tier) => activeQuestions().filter((q) => (q.group || 'vpn') === group && (q.tier || 'basic') === tier).map(card);
    const extra = QUESTIONS.filter((q) => q.tier === 'extra');
    const extraAnswered = extra.filter((q) => state.answers[q.id]).length;
    const extraBox = h('details', { class: 'extra-questions', open: state.extraOpen || extraAnswered > 0 },
      h('summary', {}, h('span', { class: 'extra-title' }, `できれば答えてほしい質問（${extra.length}問）`),
        h('span', { class: 'muted small' }, extraAnswered ? `　${extraAnswered}問 回答済み` : '　さらに守りを固め、入られても早く立ち直るための質問です')),
      h('h4', {}, 'VPN・機器'), pick('vpn', 'extra'),
      h('h4', {}, 'Webサイト・アプリ・データ'), pick('web', 'extra'),
      h('h4', {}, '入られても早く立ち直るために'), pick('recover', 'extra'));
    extraBox.addEventListener('toggle', () => { state.extraOpen = extraBox.open; });

    return h('div', { class: 'card question-corner' },
      h('h2', {}, '質問コーナー'),
      h('p', {}, '外からの診断（機器とそのバージョンの照合）だけでは分からない、ハッキングでよく狙われる脆弱性がどうなっているかを、質問で確かめます。'),
      h('h3', {}, '機器のバージョン'),
      h('p', { class: 'muted small' }, '機器の管理画面で確認したバージョンを入れると、悪用済みの脆弱性に当てはまるかを照合します（パソコンの中のデータと比べるだけで、通信はしません）。'),
      versionRows,
      h('h3', {}, 'まず答えてほしい質問'),
      h('h4', {}, 'VPN・機器'),
      pick('vpn', 'basic'),
      h('h4', {}, 'Webサイト・アプリ・お客さんのデータ'),
      h('p', { class: 'muted small' }, '最近の大きな情報流出は、VPN だけでなく、お客さん向けの Webサイト・アプリ・管理画面・委託先からも起きています。ここは外から確かめられない（確かめるには攻撃と同じことが必要な）ので、質問で確認します。'),
      pick('web', 'basic'),
      hasShop() ? [h('h4', {}, 'ネットショップの会員ログイン'),
        h('p', { class: 'muted small' }, 'よそで漏れた ID とパスワードを試される攻撃への備えです。制作会社や、ネットショップの提供元に聞かないと分からないことがあります。'),
        pick('shop', 'basic')] : null,
      h('h4', {}, '入られても立ち直るために'),
      h('p', { class: 'muted small' }, '入口をいくら固めても、侵入を完全には防げません。ランサムウェア（データを人質にとる攻撃）に入られても、事業を止めずに戻すための備えです。'),
      pick('recover', 'basic'),
      extraBox);
  }

  function versionRow(where, p, redraw) {
    const key = `${where}|${p.id}`;
    const input = h('input', { type: 'text', class: 'version-input', placeholder: `例：${p.versionExample || '7.2.8'}`, value: p.version || '' });
    const btn = h('button', { type: 'button', class: 'btn' }, '照合する');
    const msg = h('span', { class: 'small' });
    btn.addEventListener('click', async () => {
      try {
        const r = await call('checkVersion', { productId: p.id, version: input.value, where });
        state.versionFindings[key] = r.findings;
        redraw();
      } catch (e) {
        msg.replaceChildren(h('span', { class: 'error' }, e.message));
      }
    });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') btn.click(); });
    const done = state.versionFindings[key];
    return h('div', { class: 'version-row' },
      h('div', { class: 'version-head' }, h('b', {}, p.name), h('span', { class: 'muted small' }, `（${where}）`),
        p.version ? h('span', { class: 'small' }, ` 外から読み取ったバージョン：${p.version}`) : null,
        done ? h('span', { class: `badge badge-${done[0].level}` }, `照合済み：${LEVEL[done[0].level].label}`) : null),
      p.versionGuide && p.versionGuide.length ? h('details', { class: 'guide' }, h('summary', {}, 'バージョンの確認場所'),
        h('ol', {}, p.versionGuide.map((g) => h('li', {}, g))),
        h('p', { class: 'muted small' }, 'わからないときは保守業者に「VPN機器のファームウェアのバージョンを教えてください」と聞いてください。')) : null,
      h('div', { class: 'row' }, input, btn, msg));
  }

  function manualVersionRow(products, redraw) {
    const select = h('select', {}, h('option', { value: '' }, '（製品を選ぶ）'), products.map((p) => h('option', { value: p.id }, p.name)));
    const input = h('input', { type: 'text', class: 'version-input', placeholder: 'バージョン' });
    const btn = h('button', { type: 'button', class: 'btn' }, '照合する');
    const guide = h('div');
    const msg = h('span', { class: 'small' });
    select.addEventListener('change', () => {
      const p = products.find((x) => x.id === select.value);
      input.placeholder = p ? `例：${p.versionExample}` : 'バージョン';
      guide.replaceChildren(p ? h('ol', { class: 'small' }, p.versionGuide.map((g) => h('li', {}, g))) : '');
    });
    btn.addEventListener('click', async () => {
      try {
        const r = await call('checkVersion', { productId: select.value, version: input.value, where: '手入力の機器' });
        state.versionFindings[`手入力|${select.value}|${input.value}`] = r.findings;
        redraw();
      } catch (e) {
        msg.replaceChildren(h('span', { class: 'error' }, e.message));
      }
    });
    return h('div', {},
      vpnMakerGuide(),
      h('details', { class: 'version-row manual' },
        h('summary', {}, '診断で見つからなかった機器のバージョンも照合する（社内からしか見えないVPN・製品を見分けられなかったVPNなど）'),
        h('div', { class: 'row' }, select, input, btn, msg), guide));
  }

  // VPN 機器のメーカーと製品名の調べ方（このツールが見分けられなかったとき・一覧にない製品のとき）
  function vpnMakerGuide() {
    const soft = [
      ['FortiClient', 'Fortinet（FortiGate）'], ['GlobalProtect', 'Palo Alto Networks'], ['Cisco Secure Client（AnyConnect）', 'Cisco'],
      ['Ivanti Secure Access（Pulse Secure）', 'Ivanti'], ['NetExtender・Mobile Connect', 'SonicWall'], ['Check Point Endpoint Security・Check Point Mobile', 'Check Point'],
      ['BIG-IP Edge Client・F5 Access', 'F5'], ['MotionPro', 'Array Networks'], ['SecuExtender', 'Zyxel'], ['WatchGuard Mobile VPN with SSL', 'WatchGuard'],
      ['Sophos Connect', 'Sophos'], ['Citrix Secure Access', 'Citrix（NetScaler）'], ['Juniper Secure Connect', 'Juniper'],
    ];
    return h('details', { class: 'q-howto vpn-maker' },
      h('summary', {}, 'VPN 機器のメーカーと製品名の調べ方（このツールで見分けられなかったとき）'),
      h('ol', {},
        h('li', {}, '社外から VPN につなぐとき、パソコンで開いているソフトの名前を見ます（「設定」→「アプリ」の一覧でも分かります）。ソフトの名前から、機器のメーカーが分かります。',
          h('table', { class: 'plain' }, h('thead', {}, h('tr', {}, h('th', {}, 'ソフトの名前'), h('th', {}, '機器のメーカー'))),
            h('tbody', {}, soft.map(([a, b]) => h('tr', {}, h('td', {}, a), h('td', {}, b))))),
          h('p', { class: 'muted small' }, 'Windows に最初から入っている VPN 機能だけを使っている場合は、この方法ではメーカーが分かりません。次の方法で調べてください。')),
        h('li', {}, '機器の本体（前面や裏側）のシールで、メーカー名と型番を見ます。機器は、サーバー室やネットワーク機器の棚にあることが多いです。'),
        h('li', {}, '分からなければ、保守業者に「VPN 機器のメーカー・型番・ファームウェアのバージョンを教えてください」と聞きます。')),
      h('p', {}, h('b', {}, 'メーカーが分かったら：'), 'すぐ下の「診断で見つからなかった機器のバージョンも照合する」で製品を選び、バージョンを入れて「照合する」を押してください。'),
      h('p', {}, h('b', {}, '一覧にない製品のときは：')),
      h('ol', {},
        h('li', {}, 'インターネットで「メーカー名　セキュリティアドバイザリ」と検索し、メーカーのセキュリティ情報のページを開きます。今のバージョンが「修正済み（Fixed）」より古い弱点がないかを見ます。'),
        h('li', {}, 'JPCERT/CC の注意喚起の一覧（', h('a', { href: 'https://www.jpcert.or.jp/at/', target: '_blank', rel: 'noopener noreferrer' }, 'www.jpcert.or.jp/at/'), '）で、メーカー名や製品名を探します。日本で被害が出ている弱点は、ここに載ることが多いです。'),
        h('li', {}, '保守業者に「今のバージョンに、修正版が出ている脆弱性はありますか。あれば更新してください」と聞きます。')));
  }

  function hostDetail(r) {
    const rules = window.PORT_LEVELS || {};
    return h('details', { class: 'host-detail' },
      h('summary', {}, '専門的な記録（保守業者向け）'),
      h('p', { class: 'small' }, `住所（IPアドレス）：${r.ip}`),
      h('p', { class: 'small' }, '外からつながる入口：', r.visiblePorts.length ? r.visiblePorts.map((v) => h('span', { class: `chip chip-${(rules[v.port] || {}).level || 'warn'}` }, `${v.port} ${v.name}`)) : '（記録なし）'),
      r.pages.length ? h('ul', { class: 'small' }, r.pages.map((p) => h('li', {}, p.error ? `${p.port}番：${p.error}` :
        `${p.port}番：${p.visits.map((v) => `${v.url}（${v.status}）`).join(' → ')}${p.title ? `　題名「${p.title}」` : ''}${p.product ? `　→ ${p.product} の特徴` : ''}`))) : null,
      h('details', { class: 'comms' }, h('summary', {}, `このツールがこの機器と行った通信（${r.communications.length}回）`),
        r.communications.length ? h('table', {}, h('tbody', {}, r.communications.map((c) => h('tr', {},
          h('td', {}, new Date(c.at).toLocaleTimeString('ja-JP')), h('td', {}, c.kind === 'tls' ? 'TLS接続' : 'GET'), h('td', {}, c.description), h('td', {}, c.result))))) : h('p', { class: 'small' }, '通信していません（公開データだけで判断）。')));
  }

  function limitsNote() {
    return h('div', { class: 'card limits' },
      h('h3', {}, 'この診断で分かること・分からないこと'),
      h('ul', {},
        h('li', {}, '見つけられるのは、会社のドメイン（メールアドレスの「@」の後ろ）の公開記録・入力したアドレス・固定IPに出てくる機器です。会社の名前がつかない機器は、固定IPを入力しないと見つかりません。'),
        h('li', {}, '「外からつながる入口」は公開データ（Shodan InternetDB）の記録で、1〜2週間ほど前の状態のことがあります。'),
        h('li', {}, '照合できるのは、公表済みで実際に悪用された脆弱性（米国の政府機関 CISA の一覧）です。まだ公表されていない弱点は見つけられません。'),
        h('li', {}, h('b', {}, '次のことは、このツールでは分かりません：'), '自社のWebサイト・アプリの作りの欠陥（専門の会社の脆弱性診断が必要です）、委託先が管理している設備の弱点、まだ修正版が出ていない弱点（ゼロデイ）、すでに入られているかどうか（入られた跡の調査は専門の会社に依頼してください）。'),
        h('li', {}, 'フィッシング（だましメール）や、社内の人による不正は対象外です。パソコンのウイルス対策や社員教育なども確かめないので、IPA の自社診断をあわせて使ってください。')));
  }

  async function saveReport(entries, asks, format) {
    const html = window.Report.build({
      title: '弱点チェックの報告書',
      checkedAt: state.results.checkedAt,
      targets: state.results.results.map((r) => `${r.name}（${r.ip}）`),
      entries, asks,
      notSelected: notSelectedDangers(),
      shopsNotChecked: shopsNotChecked(),
      vulndb: state.results.vulndb,
    });
    const d = new Date();
    await window.Api.saveReport({ html, baseName: `脆弱性チェッカー_弱点チェック_${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`, format });
  }

  window.Entrance = {
    init(info) {
      state.info = info;
      render();
    },
    // 入力や結果があるか（最初に戻る前に確かめるため）
    hasWork() {
      if (state.step > 1) return true;
      return [...root.querySelectorAll('input[type="text"], textarea')].some((el) => el.value.trim());
    },
    // 最初の画面に戻る（入力・結果・答えを全部消す）
    reset() {
      const info = state.info;
      Object.assign(state, freshState(), { info });
      render();
    },
  };
})();
