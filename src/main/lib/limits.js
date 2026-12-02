'use strict';
// =====================================================================
// limits.js … 通信の「上限」と「間隔」の決まりをまとめたファイル
//
// このツールは「普通の人がブラウザで1回ページを開く」程度の通信しかしない、
// という約束を守るため、ここで回数と間隔を強制します。
// 数字を大きくすると約束を破ることになるので、むやみに変えないでください。
// =====================================================================

const LIMITS = Object.freeze({
  // 1つの入口（ホスト名）あたりの通信の上限
  // TLS接続（暗号化通信を始めるための「あいさつ」）：Webの入口ごとに1回（最大3つ）＋ 古いTLSの確認2回
  MAX_TLS_HANDSHAKES: 5,

  // ログイン画面へのGET（ページを「見るだけ」の要求）：入口ごとに転送を含めて2回まで、合計6回まで
  MAX_HTTP_GETS: 6,

  // 1つの入口での通信の合計上限
  MAX_TOTAL_REQUESTS: 10,

  // 1回の診断で調べる Web の入口（ポート）の最大数（InternetDB で開いていると分かったものだけ）
  MAX_WEB_PORTS: 3,

  // 通信と通信のあいだは最低これだけ空ける（ミリ秒。1000ミリ秒＝1秒）
  MIN_INTERVAL_MS: 1000,

  // 相手が応答しないときに待つ最大時間（ミリ秒）
  TIMEOUT_MS: 8000,

  // 受け取るページの最大サイズ（これ以上は読まずに切る）
  MAX_BODY_BYTES: 1_000_000,

  // 1回の診断で選べる機器の最大数（自社の機器を全部診断できる数。上の「1台あたり」の上限はそのまま）
  MAX_TARGETS: 300,

  // 同時に診断する機器の数（住所＝IPアドレスが違うものだけ同時に。同じ住所の機器は1台ずつ）
  PARALLEL_HOSTS: 4,

  // 相手のサーバに名乗る名前。正直に「自己診断ツール」と名乗る
  USER_AGENT: 'vuln-checker/2.0 (self-check by site owner)',
});

// 指定したミリ秒だけ待つ小さな関数
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// 上限を超えたときに投げるエラー（画面に理由を出すため、専用の印をつける）
class BudgetError extends Error {
  constructor(message) {
    super(message);
    this.name = 'BudgetError';
  }
}

// ---------------------------------------------------------------------
// Budget（予算）… 1回の診断ごとに1つ作り、通信のたびに必ずこれを通す。
//   - 回数を数え、上限を超えそうなら通信させない
//   - 前の通信が終わってから MIN_INTERVAL_MS 経つまで待つ
//   - 何をしたかを記録し、画面に「このツールが行った通信」として出す
// ---------------------------------------------------------------------
class Budget {
  constructor() {
    this.counts = { tls: 0, http: 0 }; // 種類ごとの回数
    this.total = 0;                    // 合計回数
    this.lastEndAt = 0;                // 前の通信が終わった時刻
    this.log = [];                     // 通信の記録（画面表示用）
  }

  // その種類の通信が、あと何回できるか
  remaining(kind) {
    const max = kind === 'tls' ? LIMITS.MAX_TLS_HANDSHAKES : LIMITS.MAX_HTTP_GETS;
    return Math.max(0, Math.min(max - this.counts[kind], LIMITS.MAX_TOTAL_REQUESTS - this.total));
  }

  // 通信を1回行う。fn の中に実際の通信処理を書いて渡す。
  //   kind … 'tls' か 'http'
  //   description … 画面に出す説明（例：「GET https://… 」）
  async run(kind, description, fn) {
    if (this.remaining(kind) <= 0) {
      throw new BudgetError(`通信回数の上限に達したため、これ以上は通信しません（${description}）`);
    }
    // 前の通信から間を空ける
    const wait = this.lastEndAt + LIMITS.MIN_INTERVAL_MS - Date.now();
    if (wait > 0) await sleep(wait);

    this.counts[kind] += 1;
    this.total += 1;
    const entry = { at: new Date().toISOString(), kind, description, result: '' };
    this.log.push(entry);
    try {
      const value = await fn();
      entry.result = '完了';
      return value;
    } catch (err) {
      entry.result = `失敗（${err.code || err.message}）`;
      throw err;
    } finally {
      this.lastEndAt = Date.now(); // 終わった時刻を覚えて、次の通信の間隔を測る
    }
  }
}

module.exports = { LIMITS, Budget, BudgetError, sleep };
