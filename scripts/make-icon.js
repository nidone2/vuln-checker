'use strict';
// =====================================================================
// make-icon.js … アプリのアイコン（build/icon.png、512×512）を虫めがねのロゴから作る
//   実行：npx electron scripts/make-icon.js
//   （Electron の画面に SVG を描いて、そのまま画像として保存します）
// =====================================================================
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 32 32">
<defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6383ff"/><stop offset="1" stop-color="#2f56e0"/></linearGradient></defs><rect width="32" height="32" rx="9" fill="url(#lg)"/><circle cx="14.5" cy="14.5" r="7" fill="none" stroke="#fff" stroke-width="2.4"/><path d="m19.9 19.9 4.9 4.9" stroke="#fff" stroke-width="2.9" stroke-linecap="round"/><path d="m11.5 14.7 2.2 2.2 3.9-4.1" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 512, height: 512, show: false, frame: false, transparent: true, useContentSize: true, webPreferences: { offscreen: true } });
  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`<html><body style="margin:0;background:transparent">${SVG}</body></html>`)}`);
  await new Promise((r) => setTimeout(r, 500));
  const image = await win.webContents.capturePage({ x: 0, y: 0, width: 512, height: 512 });
  const out = path.join(__dirname, '..', 'build', 'icon.png');
  fs.writeFileSync(out, image.resize({ width: 512, height: 512 }).toPNG());
  console.log(`できました：${out}`);
  app.exit(0);
});
