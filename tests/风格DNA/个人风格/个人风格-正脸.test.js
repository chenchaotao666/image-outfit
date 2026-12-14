const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { buildCase, policy } = require('./正脸验证.cjs');

test('正脸样本使用女性九类规则，隔离旧风格、检测分类和历史档位', () => {
  const report = {
    profile: { gender: '女', age: 28, height: 165, weight: 50 },
    geometry: { classifications: { face: '旧分类' }, body: { status: 'unavailable' } },
    analysis: { details: { styleIndex: 0, styleReason: '旧结论', volume: 1 } },
    photoInputs: { face: true, body: true }
  };
  const { messages, selection } = buildCase(report);
  const prompt = messages[0].content;
  assert.match(prompt, /年龄（岁）：28/);
  assert.match(prompt, /身高（cm）：165/);
  assert.match(prompt, /体重（kg）：50/);
  assert.match(prompt, /是否上传全身照：false/);
  assert.match(prompt, /身材数据（全身照估算）：null/);
  assert.doesNotMatch(prompt, /旧分类|旧结论|稳重绅士|\{\{/);
  assert.equal(policy.config.rules.length, 9);
  assert.deepEqual(selection.primary, [0,1,2,3,4,5,6,7,8]);
  assert.deepEqual(selection.eligible, selection.primary);
  const content = messages[1].content;
  assert.deepEqual(JSON.parse(content[0].text), { styleCandidates: selection });
  assert.equal(content.length, 2);
  const url = content[1].image_url.url;
  assert.ok(url.startsWith('data:image/jpeg;base64,'));
  const image = Buffer.from(url.split(',')[1], 'base64');
  assert.equal(createHash('sha256').update(image).digest('hex'),
    '46f2a85ebd9dc039f95694fb4bc2adbc4f1d6e4a96b0344c2d88ac6d7f4251bb');
});

test('缺失体重不写成零，男性报告不能误配女性正脸', () => {
  const { messages } = buildCase({ profile: { gender: '女' } });
  assert.match(messages[0].content, /体重（kg）：null/);
  assert.throws(() => buildCase({ profile: { gender: '男' } }), /女性报告/);
});
