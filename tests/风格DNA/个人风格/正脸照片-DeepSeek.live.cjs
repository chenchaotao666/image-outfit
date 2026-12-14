// 显式运行才调用模型。仅查询与 female-face.jpg 配对的报告，不按日期猜测用户。
const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { loadEnv, config } = require('../../../server/config');
const personal = require('../../../server/styling/personal-style');
const { view } = require('../../../miniprogram/packages/analysis/utils/report-v2');
const guide = require('../../../miniprogram/shared/guides/style-guide');
const { buildCase, policy } = require('./正脸验证.cjs');

test('女性个人风格 · 当前数据库资料与指定正脸照', async t => {
  loadEnv();
  const cfg = config();
  assert.ok(cfg.apiKey, '缺少 DEEPSEEK_API_KEY');
  const db = new DatabaseSync(cfg.databaseFile, { readOnly: true });
  let report;
  try {
    const row = db.prepare('SELECT content FROM reports WHERE id=?').get('ai-47868b5a-01b8-4213-a871-5539059a032d');
    assert.ok(row, '未找到样本对应的女性报告');
    report = JSON.parse(row.content);
  } finally {
    db.close();
  }
  const { messages, selection } = buildCase(report);
  const response = await fetch(cfg.baseUrl + '/chat/completions', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(cfg.timeout),
    headers: { Authorization: 'Bearer ' + cfg.apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: cfg.model, messages, temperature: 0, max_tokens: 650,
      thinking: { type: 'disabled' }, response_format: { type: 'json_object' } })
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  const choice = result.choices[0];
  assert.equal(choice.finish_reason, 'stop');
  const { details } = JSON.parse(choice.message.content);
  const { styleIndex, secondaryStyleIndex, styleReason, styleScores } = details;
  t.diagnostic(JSON.stringify({ model: result.model, styleIndex, secondaryStyleIndex, styleReason, styleScores }));
  assert.equal(styleScores.length, policy.config.rules.length);
  assert.ok(selection.primary.includes(styleIndex));
  assert.ok(secondaryStyleIndex === null || selection.eligible.includes(secondaryStyleIndex));
  assert.notEqual(secondaryStyleIndex, styleIndex);
  assert.ok(typeof styleReason === 'string' && styleReason.trim() && [...styleReason].length <= 120);
  assert.match(styleReason, /眉|眼|鼻|唇|颌|颧|轮廓|脸型|五官/);
  assert.doesNotMatch(styleReason, /Face\+\+|原报告|历史报告|全身照|styleCandidates/i);

  // 只在内存内验证新结果能通过业务校验并显示在报告和解析页。
  Object.assign(report.analysis.details, { styleIndex, secondaryStyleIndex, styleReason, styleScores });
  const audit = personal.apply(report.analysis, {}, policy, selection);
  assert.equal(audit.index, styleIndex);
  assert.equal(audit.secondary?.index ?? null, secondaryStyleIndex);
  report.personalStyleAudit = audit;
  report.versions.styleCatalog = policy.config.version;
  const vm = view(report);
  assert.equal(vm.styleStory.complete, true);
  assert.deepEqual(vm.radar.map(axis => axis.score), styleScores);
  t.diagnostic(vm.radar.map(axis => axis.name + ' ' + axis.score).join('，'));
  assert.equal(vm.primaryStyle, policy.config.rules[styleIndex].label);
  assert.ok(vm.styleStory.after.includes(styleReason.trim()));
  assert.equal(guide.view(report).basis, styleReason.trim());
  t.diagnostic('主风格「' + vm.primaryStyle + '」 ' + vm.styleStory.secondary);
});
