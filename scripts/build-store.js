'use strict';
// =====================================================================
// build-store.js … Microsoft Store に出す形（.appx）を作る（npm run dist:store）
//
//   - Store の識別用の値は store.json に書く（Partner Center の「製品 ID」の画面に出る値）
//       identityName           … Package/Identity/Name
//       publisher              … Package/Identity/Publisher（CN=…）
//       publisherDisplayName   … Package/Properties/PublisherDisplayName
//   - 署名はしない（Store が審査のあとに Microsoft の署名を付ける）
//   - できたものは dist-store/ に出る。これを Partner Center にアップロードする
//
//   メモ：electron-builder がダウンロードする makeappx は、置き場所のままだと起動できないことがある
//   （Windows の「サイド バイ サイド構成が正しくない」）。別の場所（.store-kit/）に写すと動くので、写してから使う。
// =====================================================================

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const store = JSON.parse(fs.readFileSync(path.join(ROOT, 'store.json'), 'utf8'));
for (const key of ['identityName', 'publisher', 'publisherDisplayName']) {
  if (!store[key] || /（|ここに/.test(store[key])) {
    console.error(`store.json の ${key} が入っていません。Partner Center の「製品 ID」の画面の値を入れてください。`);
    process.exit(1);
  }
}

// makeappx などの道具を .store-kit/ に用意する
function prepareKit() {
  const kit = path.join(ROOT, '.store-kit');
  if (fs.existsSync(path.join(kit, 'makeappx.exe'))) return kit;
  const cache = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'electron-builder', 'Cache');
  const roots = fs.existsSync(cache) ? fs.readdirSync(cache).filter((d) => d.startsWith('winCodeSign')) : [];
  for (const r of roots) {
    for (const sub of [path.join(cache, r), ...fs.readdirSync(path.join(cache, r)).map((s) => path.join(cache, r, s))]) {
      const tools = path.join(sub, 'windows-10', 'x64');
      if (fs.existsSync(path.join(tools, 'makeappx.exe'))) {
        fs.cpSync(tools, kit, { recursive: true });
        fs.cpSync(path.join(sub, 'appxAssets'), path.join(kit, 'appxAssets'), { recursive: true });
        return kit;
      }
    }
  }
  console.error('makeappx が見つかりません。先に一度 npm run dist を実行して、electron-builder の道具をダウンロードしてください。');
  process.exit(1);
}

const kit = prepareKit();
const args = [
  'electron-builder', '--win', 'appx',
  '-c.directories.output=dist-store',
  `-c.appx.identityName=${store.identityName}`,
  `-c.appx.publisher=${store.publisher}`,
  `-c.appx.publisherDisplayName=${store.publisherDisplayName}`,
];
const r = spawnSync('npx', args, { cwd: ROOT, stdio: 'inherit', shell: true, env: { ...process.env, ELECTRON_BUILDER_WINDOWS_KITS_PATH: kit } });
process.exit(r.status ?? 1);
