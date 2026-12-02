// =====================================================================
// api.js（画面側）… メイン側の機能を呼ぶための窓口
//   アプリ（Electron）では preload.js の window.appBridge を使い、
//   開発用のブラウザ版（scripts/dev-web.js）では同じことを HTTP で行います。
// =====================================================================

(function () {
  'use strict';

  async function call(name, input) {
    if (window.appBridge) {
      const r = await window.appBridge.call(name, input || {});
      if (r.error) throw new Error(r.error);
      return r.ok;
    }
    const res = await fetch('/api/call', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, input: input || {} }),
    });
    const j = await res.json();
    if (j.error) throw new Error(j.error);
    return j.ok;
  }

  // 進み具合を受け取る。戻り値の関数を呼ぶと受け取りをやめる
  function onProgress(fn) {
    if (window.appBridge) return window.appBridge.onProgress(fn);
    const es = new EventSource('/api/progress');
    es.onmessage = (e) => fn(JSON.parse(e.data));
    return () => es.close();
  }

  // 報告書を保存する（アプリ：保存場所を選んで PDF / HTML、ブラウザ版：HTML をダウンロード）
  async function saveReport({ html, baseName, format }) {
    if (window.appBridge) {
      const r = await window.appBridge.saveReport({ html, baseName, format });
      return r.ok;
    }
    const blob = new Blob([html], { type: 'text/html' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${baseName}.html`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    return a.download;
  }

  window.Api = { call, onProgress, saveReport, isApp: !!window.appBridge };
})();
