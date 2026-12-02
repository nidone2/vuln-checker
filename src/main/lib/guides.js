'use strict';
// =====================================================================
// guides.js … 結果の項目に、初めての人向けの説明を付ける（文章は rules/guides.json）
//   state（どういう状態か）・normalLabel / normal（普通はどうか）・steps（直す手順）
//   問題のない項目（OK）には付けない
// =====================================================================

const { loadRules } = require('./signals');

// {port} {ip} {hint} を実際の値に置き換え、"@close" を共通の手順に広げる
function fill(guide, values, rules) {
  const put = (s) => String(s || '').replace(/\{(port|ip|hint)\}/g, (_, key) => values[key] || '');
  return {
    short: put(guide.short),
    state: put(guide.state),
    normalLabel: put(guide.normalLabel),
    normal: put(guide.normal),
    steps: (guide.steps || []).flatMap((s) => (s === '@close' ? rules.closeSteps : [s])).map(put),
  };
}

// 入口（ポート）の項目に付ける説明
function portGuide(port, ip) {
  const rules = loadRules('guides.json');
  const kind = rules.portKindOf[String(port)] || 'unknown';
  const hint = rules.unknownHints[String(port)];
  return fill(rules.portKinds[kind], {
    port: String(port),
    ip: ip || 'この機器の住所',
    hint: hint ? `この番号は、${hint}によく使われます（目安です）。` : '',
  }, rules);
}

// 入口以外の項目に付ける説明（題名の先頭で見分ける）
function addItemGuide(finding, ip) {
  if (finding.level === 'ok' || finding.state || /確認できませんでした/.test(finding.what)) return finding;
  const rules = loadRules('guides.json');
  const guide = rules.items.find((g) => finding.title.startsWith(g.title));
  return guide ? { ...finding, ...fill(guide, { ip }, rules) } : finding;
}

module.exports = { portGuide, addItemGuide };
