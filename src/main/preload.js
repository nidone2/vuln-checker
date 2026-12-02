'use strict';
// =====================================================================
// preload.js … 画面側に渡す「決まった窓口」
//   画面からは window.appBridge の3つの機能だけが使えます。
//   （Node の機能やファイル・ネットワークを、画面から直接使わせないため）
// =====================================================================

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('appBridge', {
  isApp: true,
  // api.js の関数を呼ぶ
  call: (name, input) => ipcRenderer.invoke('app:call', name, input),
  // 進み具合（「〇〇を調べています」）を受け取る
  onProgress: (fn) => {
    const handler = (_event, message) => fn(message);
    ipcRenderer.on('app:progress', handler);
    return () => ipcRenderer.removeListener('app:progress', handler);
  },
  // 報告書を保存する
  saveReport: (options) => ipcRenderer.invoke('app:saveReport', options),
});
