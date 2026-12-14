const test = require('node:test');
const assert = require('node:assert/strict');
const catalog = require('../../../miniprogram/shared/guides/style-catalog');
const guide = require('../../../miniprogram/shared/guides/style-guide');
const personal = require('../../../server/styling/personal-style');
const { geometry, analysis } = require('../测试数据.cjs');

for (const gender of ['男','女']) {
  const policy = personal.load(gender);
  test(gender + '性报告从服务端推荐到解析卡片的名称、依据与图例一致', () => {
    const profile = { gender };
    assert.deepEqual(catalog.names({ profile }), policy.config.rules.map(r => r.label));
    for (const rule of policy.config.rules) {
      const a = analysis();
      a.details.styleIndex = rule.index;
      const personalStyleAudit = personal.apply(a, geometry(), policy);
      const report = { profile, analysis: a, personalStyleAudit, versions: { styleCatalog: policy.config.version } };
      const card = guide.view(report);
      assert.equal(card.label, rule.label);
      assert.equal(card.basis, personalStyleAudit.reason);
      assert.ok(card.cover && card.looks.length > 0);
      for (const look of card.looks) {
        assert.ok(look.image);
        assert.ok([gender,'通用'].includes(look.image.gender));
      }
    }
  });
}

test('旧女性目录和本次未定档的报告不会误选同编号风格', () => {
  const report = { profile: { gender: '女' }, analysis: analysis(), versions: { styleCatalog: 'legacy' } };
  assert.equal(guide.view(report).unknown, true);
  report.versions.styleCatalog = catalog.womenCatalog;
  report.personalStyleAudit = { index: null };
  assert.equal(guide.view(report).unknown, true);
});
