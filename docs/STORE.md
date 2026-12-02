# Microsoft Store に出す手順

Store 版は、GitHub の exe と同じアプリを、Store 用の形（.appx）にしたものです。Store が審査のあとに Microsoft の署名を付けるので、警告の画面（「Windows によって PC が保護されました」）が出ません。

## 1. 開発者として登録する（自分でやる）

1. https://developer.microsoft.com/ja-jp/store/register を開き、Microsoft アカウントでサインインする
2. 「個人（Individual）」で登録する。本人確認（身分証など）の画面が出たら、案内に従う
   - 個人の登録は無料（2025年9月から）。料金が出る画面になったら、いったん止めて確かめる
3. 発行元の表示名（Publisher display name）を決める。Store で「作った人」として表示される名前（例：nidone2）

## 2. アプリの名前を予約して、識別用の値をもらう（自分でやる）

1. Partner Center（https://partner.microsoft.com/dashboard ）の「アプリとゲーム」→「新しい製品」→ **「MSIX または PWA アプリ」** を選ぶ（「EXE または MSI アプリ」ではない）
2. 名前「脆弱性チェッカー」を予約する
3. 「製品 ID」（Product identity）の画面を開き、次の3つの値を `store.json` に入れる（またはそのまま伝える）
   - Package/Identity/Name → `identityName`
   - Package/Identity/Publisher（`CN=` で始まる） → `publisher`
   - Package/Properties/PublisherDisplayName → `publisherDisplayName`

## 3. Store 用の形を作る

```powershell
npm run dist:store
```

`dist-store` フォルダに `脆弱性チェッカー 2.0.0.appx` ができる。これをアップロードする。

## 4. 提出する（自分でやる）

Partner Center の提出（Submission）の画面で、下の「掲載する内容」を入れて、`.appx` をアップロードし、審査に出す。審査には数日かかることがある。

---

## 掲載する内容

### 基本

| 項目 | 内容 |
|---|---|
| 名前 | 脆弱性チェッカー |
| カテゴリ | セキュリティ（Security） |
| 価格 | 無料 |
| プライバシーポリシーの URL | https://github.com/nidone2/vuln-checker/blob/main/PRIVACY.md |
| サポートの連絡先（Web サイト） | https://github.com/nidone2/vuln-checker/issues |
| 個人情報を扱うか | 「はい」（インターネットに問い合わせるため。内容はプライバシーポリシーのとおり） |

### 説明（Description）

```
会社のシステムの脆弱性を洗い出す、中小企業の情報システム担当の方のための無料のアプリです。

ランサムウェアなどの被害の多くは、VPN 機器やリモートデスクトップ、Webサイトの管理画面などの脆弱性から入られています。警察庁の調べでは、ランサムウェアの侵入口は VPN 機器が 66.3%、リモートデスクトップが 20.7% でした（令和7年）。

このアプリは、実際の被害で原因になったところを、外からの診断と質問で拾い出します。会社のホームページかメールアドレスを入れるだけで、公開されている記録から会社の機器を探し、危ない入口や、修正していない VPN 機器などを見つけます。

脆弱性が見つかったら、何をすればいいかと、保守業者にそのまま送れるメールの文までお伝えします。上司や業者に渡す報告書（PDF）も作れます。

・無料で使えます
・診断の結果や質問の答えは、外に送りません
・機器にログインや攻撃はしません
・架空の会社「テスト商事」で、最後まで試せます

※ 必ず自社の機器だけに使ってください。ほかの会社の機器を許可なく診断すると、法律に触れるおそれがあります。
※ 自社Webサイト・アプリの設計や実装上の不備までは確認できません（専門業者による脆弱性診断が必要です）。
```

### 機能（Product features）

```
会社の機器を、公開されている記録から自動で探す
VPN 機器の製品とバージョンを、実際に悪用された脆弱性と照合する
リモートデスクトップやファイル共有など、外から直接つながる危ない入口を見つける
質問で、多要素認証・使っていないID・バックアップなどの対策を確かめる
保守業者にそのまま送れる依頼のメールと、報告書（PDF）を作る
架空の会社「テスト商事」で、練習として最後まで試せる
```

### 検索のキーワード（Search terms）

```
脆弱性, セキュリティ, VPN, ランサムウェア, 情報システム
```

### 画面の画像（Screenshots）

`docs/store/` の5枚（1366×768）。作り直すときは `npx electron scripts/make-store-screenshots.js`。

1. `1-start.png` 最初の画面
2. `2-select.png` 見つかった機器を選ぶ画面
3. `3-result.png` 結果と、保守業者への依頼のメール
4. `4-device.png` 機器ごとの結果と「すること」
5. `5-question.png` 質問に答えると、すぐ下に「すること」とメールの文が出る

### 審査の担当者へのメモ（Notes for certification）

```
This app helps small companies find vulnerabilities in their own internet-facing systems (VPN devices, remote desktop, admin pages).

How to test without a real company:
On the first screen, click "テスト商事のアドレスを入れる" (fill in the sample company), then "会社の機器を探す" (find devices), "自社の機器をまとめて選ぶ" (select all), check the confirmation box, and click "診断する" (check). The sample company "Tesuto Shoji" (tesuto-shoji.test) runs only inside this PC on 127.0.0.21-40, so no external servers are contacted for it.

Network behavior:
- Only after the user enters their own company domain, the app queries public data services: crt.sh / Cert Spotter (certificate transparency logs) and Shodan InternetDB.
- It connects only to devices the user confirms are their own, with a small number of ordinary requests (up to 10 per device, at least 1 second apart). It never logs in, brute-forces passwords, scans ports, or exploits vulnerabilities.
- No data is sent to the developer. Results stay on the user's PC.

The app is free and open source: https://github.com/nidone2/vuln-checker
```

### 年齢区分（Age ratings）

質問にはすべて「いいえ」（暴力・性的な内容・ギャンブル・ユーザー同士のやり取り・位置情報などはない）。インターネットに接続することだけ、聞かれたら「はい」。
