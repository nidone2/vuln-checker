'use strict';
// =====================================================================
// make-store-assets.js … Microsoft Store 用のアイコン画像（build/appx/）を、虫めがねのロゴから作る
//   実行：npx electron scripts/make-store-assets.js
//   これが無いと、Store 版のアイコンが Electron の標準のロゴになってしまう
// =====================================================================
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

// build/icon.png と同じロゴ（make-icon.js と同じ SVG）
const LOGO = '<defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6383ff"/><stop offset="1" stop-color="#2f56e0"/></linearGradient></defs><rect width="32" height="32" rx="9" fill="url(#lg)"/><circle cx="14.5" cy="14.5" r="7" fill="none" stroke="#fff" stroke-width="2.4"/><path d="m19.9 19.9 4.9 4.9" stroke="#fff" stroke-width="2.9" stroke-linecap="round"/><path d="m11.5 14.7 2.2 2.2 3.9-4.1" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>';

// 画像の名前・大きさ・ロゴの大きさ（Store の決まりの大きさ）
const ASSETS = [
  { file: 'StoreLogo.png', w: 50, h: 50, logo: 50 },
  { file: 'Square44x44Logo.png', w: 44, h: 44, logo: 44 },
  { file: 'Square150x150Logo.png', w: 150, h: 150, logo: 100 },
  { file: 'Wide310x150Logo.png', w: 310, h: 150, logo: 100 },
  { file: 'LargeTile.png', w: 310, h: 310, logo: 200 },
  { file: 'SmallTile.png', w: 71, h: 71, logo: 50 },
];

async function makeAll() {
  const out = path.join(__dirname, '..', 'build', 'appx');
  fs.mkdirSync(out, { recursive: true });
  // 小さすぎる窓は作れないので、大きめの窓を1つ使い、左上に描いて切り取る
  const win = new BrowserWindow({ width: 400, height: 400, show: false, frame: false, transparent: true, useContentSize: true, webPreferences: { offscreen: true } });
  for (const a of ASSETS) {
    const x = (a.w - a.logo) / 2;
    const y = (a.h - a.logo) / 2;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${a.w}" height="${a.h}"><svg x="${x}" y="${y}" width="${a.logo}" height="${a.logo}" viewBox="0 0 32 32">${LOGO}</svg></svg>`;
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`<html><body style="margin:0;background:transparent;overflow:hidden">${svg}</body></html>`)}`);
    await new Promise((r) => setTimeout(r, 300));
    const image = await win.webContents.capturePage({ x: 0, y: 0, width: a.w, height: a.h });
    fs.writeFileSync(path.join(out, a.file), image.resize({ width: a.w, height: a.h }).toPNG());
  }
  win.destroy();
  console.log(`できました：${out}`);
}

app.whenReady().then(async () => {
  try {
    await makeAll();
    app.exit(0);
  } catch (e) {
    console.error('作れませんでした：', e);
    app.exit(1);
  }
});
