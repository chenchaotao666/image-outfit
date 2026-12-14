// node tests/风格DNA/头像三项判断-OpenAI.live.cjs female-face
// 使用 --all 明确选择全部头像。每张照片单独调用一次，不自动重试。
const test = require('node:test');
const assert = require('node:assert/strict');
const { portraits } = require('../头像/样本.cjs');
const { loadEnv, config } = require('../../server/config');
const { analyzeFaceStyle } = require('../../server/providers/openai-face-style');
const ids = process.argv.slice(2);
if (!ids.length && process.env.npm_lifecycle_event === 'test:face-vision:live') ids.push('--all');
loadEnv();
const settings = config().openAIVision;
const all = ids.length === 1 && ids[0] === '--all';
if (!all) for (const id of ids) assert.ok(portraits.some(p=>p.id===id), '未知头像编号 ' + id);
for (const sample of portraits.filter(p=>all || ids.includes(p.id))) {
  test(sample.id + ' · GPT 正脸三项判断', async t => {
    const start = performance.now();
    const data = await analyzeFaceStyle(sample.photo(), sample.gender, settings, new AbortController().signal);
    t.diagnostic(JSON.stringify({ id: sample.id, ms: Math.round(performance.now()-start), ...data }));
    for (const item of Object.values(data.results)) {
      assert.ok(item.evidence);
      assert.ok(Number.isInteger(item.value), '清晰样本未定档');
    }
  });
}
if (!ids.length) test.skip('需指定头像编号或 --all', () => {});
