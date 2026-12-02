'use strict';
// =====================================================================
// make-test-certs.js … テスト用の証明書と鍵を作る（dummy/certs）
//
//   テストモードのダミーサーバと、練習用の会社「テスト商事」で使う、作り物の証明書です。
//   鍵はこのパソコンで作るもので、Git には入れません（.gitignore で除外）。
//   npm start / npm test / npm run dist などの前に自動で実行され、
//   まだ無いときだけ作ります。作り直したいときは：node scripts/make-test-certs.js --force
//
//   ここで作る鍵と証明書は「このパソコンの中でのテスト専用」です。本物のサーバでは絶対に使わないこと。
//   アプリは、テスト用の認証局を、テスト商事の機器（127.0.0.21〜40）に繋ぐときだけ信頼します。
// =====================================================================

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const forge = require('node-forge');

const DIR = path.join(__dirname, '..', 'dummy', 'certs');
const FILES = ['test-ca.pem', 'localhost-ok.key', 'localhost-ok.pem', 'mismatch.key', 'mismatch.pem', 'expired.key', 'expired.pem', 'selfsigned.key', 'selfsigned.pem'];

// テスト商事・テストモードの名前（証明書の「どの名前で使えるか」の欄）
const LOCAL_NAMES = ['localhost', '*.example.test', '*.tesuto-shoji.test', 'tesuto-shoji.test', '*.haishin-pro.test'];
const sanOf = (names, ips = []) => ({
  name: 'subjectAltName',
  altNames: [...names.map((value) => ({ type: 2, value })), ...ips.map((ip) => ({ type: 7, ip }))],
});

// 鍵は Node の機能で作る（速い）。証明書づくりは node-forge で行う
function newKeys() {
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = privateKey.export({ type: 'pkcs1', format: 'pem' });
  const priv = forge.pki.privateKeyFromPem(pem);
  return { pem, priv, pub: forge.pki.setRsaPublicKey(priv.n, priv.e) };
}

let serial = 0x1000;
function makeCert({ cn, keys, issuer, issuerKey, from, to, extensions }) {
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.pub;
  cert.serialNumber = (serial++).toString(16);
  cert.validity.notBefore = from;
  cert.validity.notAfter = to;
  cert.setSubject([{ name: 'commonName', value: cn }]);
  cert.setIssuer(issuer || [{ name: 'commonName', value: cn }]);
  cert.setExtensions(extensions);
  cert.sign(issuerKey || keys.priv, forge.md.sha256.create());
  return forge.pki.certificateToPem(cert);
}

function makeAll() {
  fs.mkdirSync(DIR, { recursive: true });
  const now = new Date();
  const years = (n) => new Date(now.getFullYear() + n, now.getMonth(), now.getDate());
  const yesterday = new Date(now.getTime() - 24 * 3600 * 1000);

  // 1) テスト用の認証局（証明書を発行する役）。鍵は保存しない（使い捨て）
  const ca = newKeys();
  const caName = [{ name: 'commonName', value: 'Vuln Checker Test CA (local test only)' }];
  const caPem = makeCert({
    cn: caName[0].value, keys: ca, from: yesterday, to: years(10),
    extensions: [{ name: 'basicConstraints', cA: true, critical: true }, { name: 'keyUsage', keyCertSign: true, cRLSign: true, critical: true }],
  });
  fs.writeFileSync(path.join(DIR, 'test-ca.pem'), caPem);

  const leaf = (file, cn, san, from, to) => {
    const k = newKeys();
    const pem = makeCert({
      cn, keys: k, issuer: caName, issuerKey: ca.priv, from, to,
      extensions: [{ name: 'basicConstraints', cA: false }, { name: 'keyUsage', digitalSignature: true, keyEncipherment: true }, { name: 'extKeyUsage', serverAuth: true }, san],
    });
    fs.writeFileSync(path.join(DIR, `${file}.key`), k.pem);
    fs.writeFileSync(path.join(DIR, `${file}.pem`), pem);
  };
  // 2) 正常な証明書
  leaf('localhost-ok', 'localhost', sanOf(LOCAL_NAMES, ['127.0.0.1']), yesterday, years(10));
  // 3) 名前が一致しない証明書
  leaf('mismatch', 'other.example.test', sanOf(['other.example.test']), yesterday, years(10));
  // 4) 期限切れの証明書
  leaf('expired', 'localhost', sanOf(LOCAL_NAMES, ['127.0.0.1']), new Date('2020-01-01T00:00:00Z'), new Date('2021-01-01T00:00:00Z'));
  // 5) 自己署名（認証局を通さない）の証明書
  const self = newKeys();
  fs.writeFileSync(path.join(DIR, 'selfsigned.key'), self.pem);
  fs.writeFileSync(path.join(DIR, 'selfsigned.pem'), makeCert({
    cn: 'localhost', keys: self, from: yesterday, to: years(10),
    extensions: [{ name: 'basicConstraints', cA: false }, { name: 'extKeyUsage', serverAuth: true }, sanOf(LOCAL_NAMES, ['127.0.0.1'])],
  }));
}

const force = process.argv.includes('--force');
if (force || FILES.some((f) => !fs.existsSync(path.join(DIR, f)))) {
  makeAll();
  console.log(`テスト用の証明書を作りました：${path.relative(process.cwd(), DIR) || DIR}`);
}
