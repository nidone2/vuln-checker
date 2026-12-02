'use strict';
// =====================================================================
// test-world.js … テストモード用の「作り物の会社」（example.test）
//
//   本物の公開サービス（crt.sh・Shodan InternetDB）にも、本物の会社にも問い合わせず、
//   ここに書いた内容を返します。各ホストは、自分のPCの中のダミーサーバ
//   （dummy/dummy-servers.js、127.0.0.11〜17）につながります。
//   IPアドレスもすべて自分のPCの中（127.x）なので、外部には何も出ません。
// =====================================================================

const HOSTS = {
  'vpn.example.test':     { ip: '127.0.0.11', ports: [443, 3389], cpes: [], tags: [], vulns: [] },
  'vpn2.example.test':    { ip: '127.0.0.12', ports: [10443, 22], cpes: [], tags: [], vulns: [] },
  'old-vpn.example.test': { ip: '127.0.0.13', ports: [443, 445], cpes: [], tags: [], vulns: ['CVE-2024-21887'] },
  'www.example.test':     { ip: '127.0.0.14', ports: [80, 443], cpes: [], tags: ['cdn'], vulns: [] },
  'mail.example.test':    { ip: '127.0.0.15', ports: [25, 110, 587, 993], cpes: ['cpe:/a:exim:exim:4.87'], tags: [], vulns: [] },
  'shop.example.test':    { ip: '127.0.0.16', ports: [443], cpes: [], tags: [], vulns: [] },
  'shop2.example.test':   { ip: '127.0.0.17', ports: [443], cpes: [], tags: [], vulns: [] },
  'v6.example.test':      { ip: '::1' },  // IPv6 のアドレスしかない機器（公開データでは調べられない）
  'dev.example.test':     { ip: null }, // 証明書の記録には残っているが、今は名前解決できない（使われていない）
};

const byIp = Object.fromEntries(Object.values(HOSTS).filter((h) => h.ip && h.ports).map((h) => [h.ip, h]));

const providers = {
  allowPrivate: true, // 127.x を「社内用」とみなさない（テストのため）
  async ctNames(domain) {
    if (domain !== 'example.test') return { source: 'テスト用の作り物', names: [] };
    return { source: 'テスト用の作り物', names: Object.keys(HOSTS).map((name) => ({ name, lastCertUntil: '2027-01-01' })) };
  },
  async resolve(name) {
    const h = HOSTS[name];
    if (!h || !h.ip) throw Object.assign(new Error('not found'), { code: 'ENOTFOUND' });
    return [h.ip];
  },
  async internetdb(ip) {
    const h = byIp[ip];
    if (!h) return null;
    return { ip, ports: h.ports, cpes: h.cpes, tags: h.tags, vulns: h.vulns, hostnames: [] };
  },
};

module.exports = { HOSTS, providers };
