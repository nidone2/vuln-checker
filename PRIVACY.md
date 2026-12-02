# プライバシーポリシー（脆弱性チェッカー）

最終更新日：2026年12月3日

脆弱性チェッカー（以下「本ソフト」）は、会社のシステムの脆弱性を洗い出すための無料の Windows アプリです。本ソフトが扱う情報と、その送り先を次のとおり説明します。

## 1. 作者が受け取る情報

**ありません。** 本ソフトは、作者や作者が管理するサーバーに、情報を一切送りません。利用状況の記録（アクセス解析）や、広告のための情報収集もしません。

## 2. 本ソフトが外部に送る情報

機器を探す・脆弱性を照合するために、利用者が操作したときだけ、次の公開サービスに問い合わせます。送るのは下の表の情報だけです。

| 送り先 | 送る情報 | 目的 |
|---|---|---|
| crt.sh／Cert Spotter（証明書の公開記録） | 入力したアドレスから取り出した会社のドメイン（例：example.co.jp） | 会社の名前がついた機器を探す |
| Shodan InternetDB（インターネットの公開調査データ） | 見つかった機器のIPアドレス | 外からつながる入口があるかを調べる |
| 名前解決（DNS） | 見つかった機器の名前 | 機器のIPアドレスを調べる |
| 利用者が選んだ自社の機器 | ホームページを見るのと同じ程度の通信（1台あたり最大10回） | 証明書・設定・機器の種類を確かめる |
| CISA（米国の政府機関）・NVD（米国の脆弱性データベース） | なし（公開データを受け取るだけ） | 「脆弱性データを最新に更新」を押したときに、悪用された脆弱性の一覧を取得する |

それぞれのサービスでの情報の扱いは、各サービスの規約に従います。

## 3. 外部に送らない情報

次の情報は、利用者のパソコンの外に送りません。

- メールアドレスの「@」より前の部分
- 診断の結果
- 質問コーナーの回答
- 保存した報告書や手順書

## 4. パソコンの中に保存する情報

- 「脆弱性データを最新に更新」で取得したデータを、利用者のパソコンのアプリ用フォルダに保存します。
- 報告書や手順書は、利用者が保存を選んだ場所にだけ保存します。
- 入力したアドレスや診断の結果は、アプリを閉じると消えます（自動では保存しません）。

## 5. お問い合わせ

本ソフトについてのお問い合わせは、GitHub の Issues（https://github.com/nidone2/vuln-checker/issues）にお寄せください。

## 6. 変更

このポリシーを変更するときは、このページを更新し、最終更新日を改めます。

---

## Privacy Policy (English summary)

Vuln Checker (脆弱性チェッカー) does not send any information to the author or to any server operated by the author, and it contains no analytics or advertising.

Only when the user starts a check, the app queries public services: it sends the company domain (for example, example.co.jp) to crt.sh / Cert Spotter, the IP addresses of the found devices to Shodan InternetDB, and device names to DNS. It connects only to the devices the user confirms are their own, with a small number of ordinary requests (up to 10 per device). When the user chooses to update vulnerability data, it downloads public data from CISA and NVD without sending user data.

Check results, answers to the questions, and saved reports stay on the user's PC. Contact: https://github.com/nidone2/vuln-checker/issues
