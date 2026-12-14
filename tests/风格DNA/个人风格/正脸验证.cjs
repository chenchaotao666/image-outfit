const { portraits } = require('../../头像/样本.cjs');
const prompts = require('../../../server/styling/styling-prompts');
const personal = require('../../../server/styling/personal-style');
const policy = personal.load('女');

// 报告存 kg，提示词渲染器接收斤。只取辅助资料，避免将旧结论传给模型。
function buildCase({ profile, geometry }) {
  const { gender, age, height, weight } = profile;
  if (gender !== '女') throw Error('该样本需要女性报告');
  const body = geometry?.body?.status === 'available' && !geometry.body.mock ? geometry.body : null;
  const face = portraits.find(p => p.id === 'female-face').photo();
  const input = {
    profile: { gender, age, height, weight: Number.isFinite(weight) ? weight * 2 : null },
    images: { face }, geometry: { body }
  };
  const section = prompts.render(input).details.split('【个人风格推荐】')[1]?.split('【')[0];
  if (!section?.includes(JSON.stringify(policy.config))) throw Error('缺少女性个人风格配置');
  // 单独验证看图判断，九个方向全部开放，不预设三项档位。
  const indices = policy.config.rules.map(rule => rule.index);
  const selection = { primary: indices, eligible: indices };
  const messages = [
    { role: 'system', content: '【个人风格推荐】' + section.trimEnd() +
      '\n只返回 JSON 对象，details 中包含 styleIndex、secondaryStyleIndex、styleScores、styleReason 四个字段。' },
    { role: 'user', content: [
      { type: 'text', text: JSON.stringify({ styleCandidates: selection }) },
      { type: 'image_url', image_url: { url: face, detail: 'high' } }
    ] }
  ];
  return { messages, selection };
}

module.exports = { buildCase, policy };
