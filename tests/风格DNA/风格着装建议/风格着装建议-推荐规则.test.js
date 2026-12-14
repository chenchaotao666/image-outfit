const test = require('node:test');
const assert = require('node:assert/strict');
const knowledge = require('../../../server/styling/styling-knowledge');
const prompts = require('../../../server/styling/styling-prompts');
const { analysis, geometry } = require('../测试数据.cjs');
const policy = require('../../../config/llm-prompt/风格DNA/风格着装建议/风格着装建议-推荐规则.json');
const k = knowledge.load();

test('着装建议接收换算后的资料和配置，缺少全身照时保留未知', () => {
  const input = { profile: { height: 165, weight: 110 }, geometry: geometry() };
  const text = prompts.render(input).details.split('【风格着装建议】')[1].split('【')[0];
  assert.ok(text.includes('身高（cm）：165'));
  assert.ok(text.includes('体重（kg）：55'));
  assert.ok(text.includes('人体检测结果：null'));
  assert.ok(text.includes(JSON.stringify(policy.rules)));
  assert.ok(text.includes(policy.modules.style.outputMode));
});

test('未主动填写的偏好不能触发固定文案，保留模型的三条建议', () => {
  const a = analysis();
  const tips = ['选择平整的肩线', '用细纹面料增加变化', '保留一处配饰重点'];
  a.style.tips = [...tips];
  const context = knowledge.context({ preferences: { style: '简洁耐看' } });
  const audit = knowledge.apply(a, k, context);
  assert.equal(context.style, undefined);
  assert.ok(!audit.applied.some(x => x.target === 'style.tips'));
  assert.deepEqual(a.style.tips, tips);
});

test('固定规则命中时仅更新对应建议，三个照片维度保持原值', () => {
  const a = analysis();
  const before = structuredClone(a.details.photoStyle);
  const rule = policy.rules.find(r => r.id === 'style-simple');
  const audit = knowledge.apply(a, k, { style: '简洁耐看' });
  assert.ok(audit.applied.some(x => x.ruleId === rule.id && x.target === 'style.tips'));
  assert.deepEqual(a.style.tips, rule.set['style.tips']);
  assert.equal(a.style.tips.length, 3);
  assert.deepEqual(a.details.photoStyle, before);
});
