'use strict';
// =====================================================================
// make-store-screenshots.js … Microsoft Store に載せる画面の画像（docs/store/）を作る
//   実行：npx electron scripts/make-store-screenshots.js
//   架空の会社「テスト商事」を相手に、アプリ本体（main.js）を動かして画面を写す。
//   Store の決まり：1366×768 以上の PNG
// =====================================================================
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

require('../src/main/main.js'); // アプリ本体をそのまま起動する

const OUT = path.join(__dirname, '..', 'docs', 'store');
const W = 1366;
const H = 768;

// 画面の中で動かす手順（ボタンを押す・スクロールする）
const steps = `(() => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const root = document.getElementById('view-entrance');
  const btn = (t) => [...root.querySelectorAll('button')].find((b) => b.textContent.includes(t));
  const until = async (f) => { for (let i = 0; i < 300; i++) { const v = f(); if (v) return v; await wait(200); } throw new Error('timeout'); };
  const top = (el, gap = 76) => window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - gap, behavior: 'instant' });
  return {
    async start() { await until(() => root.querySelector('#site')); window.scrollTo(0, 0); },
    async search() {
      btn('テスト商事のアドレスを入れる').click(); btn('会社の機器を探す').click();
      await until(() => root.querySelector('table.hosts'));
      btn('自社の機器をまとめて選ぶ').click(); await wait(300);
      top(root.querySelector('.toolbar'), 90);
    },
    async diagnose() {
      root.querySelector('label.confirm input').click(); btn('診断する').click();
      await until(() => root.querySelector('.question-corner'));
      await wait(500); window.scrollTo(0, 0);
    },
    async device() {
      const d = root.querySelector('details.device'); d.open = true; await wait(300);
      top(d);
    },
    async question() {
      root.querySelector('input[name="q-mfa"][value="no"]').click(); await wait(500);
      const q = [...root.querySelectorAll('fieldset.question')].find((f) => f.querySelector('legend').textContent.startsWith('VPN の多要素認証'));
      top(q);
    },
  };
})()`;

app.whenReady().then(async () => {
  try {
    fs.mkdirSync(OUT, { recursive: true });
    await new Promise((r) => setTimeout(r, 4000));
    const win = BrowserWindow.getAllWindows()[0];
    win.setContentSize(W, H);
    await win.webContents.executeJavaScript(`window.__shots = ${steps}; true`);
    const shots = [['start', '1-start.png'], ['search', '2-select.png'], ['diagnose', '3-result.png'], ['device', '4-device.png'], ['question', '5-question.png']];
    for (const [step, file] of shots) {
      await win.webContents.executeJavaScript(`window.__shots.${step}()`);
      await new Promise((r) => setTimeout(r, 600));
      const image = await win.webContents.capturePage();
      fs.writeFileSync(path.join(OUT, file), image.resize({ width: W, height: H }).toPNG());
    }
    console.log(`できました：${OUT}`);
    app.exit(0);
  } catch (e) {
    console.error('作れませんでした：', e);
    app.exit(1);
  }
});
