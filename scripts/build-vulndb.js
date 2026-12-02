'use strict';
// =====================================================================
// build-vulndb.js … アプリに同梱する脆弱性データ（data/vulndb.json）を作り直す
//   実行：npm run update-vulndb
//   配布する前に実行して、なるべく新しいデータを同梱してください。
//   （アプリの画面の「最新に更新」でも、同じものを取り直せます）
// =====================================================================
const fs = require('node:fs');
const path = require('node:path');
const { buildVulnDb } = require('../src/main/lib/vulndb');

buildVulnDb((msg) => console.log(msg)).then((data) => {
  const file = path.join(__dirname, '..', 'data', 'vulndb.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data));
  const rows = Object.values(data.products).reduce((n, l) => n + l.length, 0);
  console.log(`できました：data/vulndb.json（KEV ${data.kevCount}件、製品 ${Object.keys(data.products).length}種類、範囲 ${rows}行、${(fs.statSync(file).size / 1e6).toFixed(1)}MB）`);
}).catch((err) => {
  console.error('作れませんでした：', err.message);
  process.exit(1);
});
