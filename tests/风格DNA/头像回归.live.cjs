// 显式运行才调用真实 DeepSeek。每张正脸共用一次完整分析，失败修复由项目提供方处理。
const test = require('node:test');
const assert = require('node:assert/strict');
const { portraits } = require('../头像/样本.cjs');
const { loadEnv, config } = require('../../server/config');
const { analyze } = require('../../server/providers/deepseek');
const judgment = require('../../server/styling/style-judgment');
const { view } = require('../../miniprogram/packages/analysis/utils/report-reference');

function runPortraitTests(keys, title) {
  const ids = new Set(process.argv.slice(2));
  for (const id of ids) {
    if (!portraits.some(p => p.id === id)) throw Error('未知头像编号 ' + id);
  }
  loadEnv();
  const cfg = config();
  const rules = judgment.load();
  const selected = portraits.filter(p => !ids.size || ids.has(p.id));
  for (const { id, gender, photo } of selected) {
    test(id + ' · DeepSeek ' + title, async t => {
      const profile = { gender };
      const geometry = { status: 'unavailable', metrics: [] };
      const input = { profile, geometry, reportVersion: 2, images: { face: photo() } };
      const analysis = await analyze(input, cfg, new AbortController().signal);
      const raw = { ...analysis.details, scaleEvidence: { ...analysis.details.scaleEvidence } };
      const audit = judgment.apply(analysis, geometry, rules, { hasFacePhoto: true });
      const vm = view({ profile, analysis, geometry, judgmentAudit: audit, mode: 'ai' }, [], []);
      const results = keys.map(key => {
        const decision = audit.dimensions.find(d => d.id === key);
        const row = vm.styleCombination.rows.find(r => r.key === key);
        t.diagnostic(JSON.stringify({ id, model: cfg.model, key, raw: raw[key],
          observations: decision.photoObservations, result: decision.result, label: decision.label,
          evidence: decision.explanation, garment: row.value }));
        return { key, decision, row };
      });
      for (const { key, decision, row } of results) {
        assert.equal(decision.basis, 'face_photo');
        assert.equal(decision.result, raw[key], key + ' 未通过规则审核');
        if (key === 'dynamics') {
          assert.ok(raw.scaleEvidence.dynamics?.trim(), '缺少动静判断依据');
          assert.equal(decision.explanation, raw.scaleEvidence.dynamics.trim());
        }
        const card = vm.referenceStyles.find(c => c.key === key);
        assert.equal(card.selected, decision.result);
        if (decision.result === null) {
          assert.ok(decision.explanation);
          assert.equal(row.value, '待补充');
          continue;
        }
        const policy = key === 'dynamics' ? rules.dynamics : rules.rules.dimensions.find(d => d.id === key);
        const level = policy.levels[decision.result];
        assert.equal(card.label, level.label);
        assert.equal(row.value, level.garmentLabel);
      }
    });
  }
}

module.exports = { runPortraitTests };
if (require.main === module) {
  runPortraitTests(['volume', 'curvature', 'dynamics'], '三项风格判断');
}
