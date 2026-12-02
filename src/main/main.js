'use strict';
// =====================================================================
// main.js … アプリ（Electron）の入口。ここから読み始めてください。
//
//   Electron（エレクトロン）＝ Web の画面を、普通の Windows アプリとして動かす仕組み。
//   - このファイル（メイン側）… 診断などの処理をする。ネットワークに出られるのはこちらだけ
//   - 画面側（src/renderer）  … 表示と操作だけ。ネットワークやファイルには直接さわれない
//   ふたつは preload.js が用意した「決まった窓口」だけでやり取りします。
//
//   起動：npm start          （通常）
//         npm run start:test （テストモード。ダミーサーバ npm run dummy と一緒に使う）
// =====================================================================

const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { api, enableTestMode } = require('./api');
const vulndb = require('./lib/vulndb');

const ROOT = path.join(__dirname, '..', '..');
const TEST_MODE = process.argv.includes('--test-mode');
const SMOKE = process.argv.includes('--smoke'); // 自動確認用：画面が開けるか確かめてすぐ終わる

if (TEST_MODE) enableTestMode(ROOT);

function createWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 880,
    minWidth: 880,
    minHeight: 600,
    title: '脆弱性チェッカー',
    icon: path.join(ROOT, 'build', 'icon.png'),
    backgroundColor: '#f5f7fa',
    show: !SMOKE,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, // 画面側からメイン側の中身を直接さわらせない
      nodeIntegration: false, // 画面側で Node の機能（ファイル・ネット）を使わせない
      sandbox: true,
    },
  });
  win.removeMenu();
  win.loadFile(path.join(ROOT, 'src', 'renderer', 'index.html'));

  // 画面の中で別のページへ移動させない。外部リンク（https）は普段のブラウザで開く
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  if (SMOKE) {
    const errors = [];
    win.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(e.message); });
    win.webContents.on('did-finish-load', async () => {
      await new Promise((r) => setTimeout(r, 1500));
      const title = await win.webContents.executeJavaScript('document.title + " / " + document.querySelectorAll("[data-view]").length + " views"');
      console.log(`SMOKE ${errors.length ? 'NG' : 'OK'}: ${title}${errors.length ? '\n' + errors.join('\n') : ''}`);
      app.exit(errors.length ? 1 : 0);
    });
  }
  return win;
}

// ---------------------------------------------------------------------
// 画面からの依頼を受ける窓口（api.js の関数だけを呼べる）
// ---------------------------------------------------------------------
ipcMain.handle('app:call', async (event, name, input) => {
  if (!Object.prototype.hasOwnProperty.call(api, name)) return { error: 'その操作はありません。' };
  const progress = (message) => { if (!event.sender.isDestroyed()) event.sender.send('app:progress', message); };
  try {
    return { ok: await api[name](input || {}, progress) };
  } catch (err) {
    if (!err.userFacing) console.error(err);
    return { error: err.userFacing ? err.message : `内部エラー：${err.message}` };
  }
});

// 報告書を PDF / HTML で保存する（保存場所はユーザーが選ぶ）
ipcMain.handle('app:saveReport', async (event, { html, baseName, format }) => {
  const parent = BrowserWindow.fromWebContents(event.sender);
  const ext = format === 'pdf' ? 'pdf' : 'html';
  const { canceled, filePath } = await dialog.showSaveDialog(parent, {
    title: '報告書を保存',
    defaultPath: path.join(app.getPath('documents'), `${baseName}.${ext}`),
    filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
  });
  if (canceled || !filePath) return { ok: null };
  if (ext === 'html') {
    fs.writeFileSync(filePath, html, 'utf8');
  } else {
    // 見えない窓で報告書を開いて、PDF に印刷する
    const hidden = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
    await hidden.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    const pdf = await hidden.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { marginType: 'default' } });
    hidden.destroy();
    fs.writeFileSync(filePath, pdf);
  }
  shell.showItemInFolder(filePath);
  return { ok: filePath };
});

app.whenReady().then(() => {
  // 「最新に更新」で取得した脆弱性データの保存先（例：C:\Users\…\AppData\Roaming\脆弱性チェッカー）
  vulndb.setUserDataDir(app.getPath('userData'));
  createWindow();
});
app.on('window-all-closed', () => app.quit());
