const fs = require('node:fs');
const path = require('node:path');
const { EnvHttpProxyAgent, fetch } = require('undici');
const { ApiError } = require('../contract');
const { guides } = require('../../miniprogram/packages/analysis/utils/style-interpretation');

const fields = { volume: '面部量感', curvature: '面部曲直感', dynamics: '造型动静' };
const keys = Object.keys(fields);
const root = path.join(__dirname, '../../config/llm-prompt/风格DNA');
const prompt = fs.readFileSync(path.join(root, 'GPT正脸三项.txt'), 'utf8').trim()
  + '\n' + keys.map(k => k + ' ' + fields[k] + '：' + guides[k].levels.map(l => l.label).join('、')).join('\n');
const chartNames = { volume:'面部量感', curvature:'曲直感', dynamics:'造型动静' };
const referenceCache = new Map();

// D2: cache only the fixed reference images, never a user's photo.
function referenceContent(gender) {
  if (gender !== '男' && gender !== '女') throw new ApiError('INVALID_PROFILE','请完善性别信息');
  if (!referenceCache.has(gender)) {
    try {
      const charts = keys.flatMap(k => {
        const name = chartNames[k];
        const bytes = fs.readFileSync(path.join(root,'D2参照图',gender+'-'+name+'.png'));
        if (bytes.length < 33 || bytes.readUInt32BE(0) !== 0x89504e47) throw new Error('Invalid PNG');
        return [
          { type:'input_text', text:name+'参照图，从左到右依次为'+guides[k].levels.map(l=>l.label).join('、') },
          { type:'input_image', image_url:'data:image/png;base64,'+bytes.toString('base64'), detail:'high' }
        ];
      });
      referenceCache.set(gender,charts);
    } catch {
      throw new ApiError('NOT_CONFIGURED','GPT 正脸分析参照图缺失或损坏',503);
    }
  }
  return referenceCache.get(gender);
}
const properties = Object.fromEntries(keys.map(k => [k, {
  type: 'object', additionalProperties: false, required: ['evidence', 'label'],
  properties: {
    evidence: { type: 'string' },
    label: { type: ['string','null'], enum: [...guides[k].levels.map(l => l.label), null] }
  }
}]));
const format = { type: 'json_schema', name: 'style_dna', strict: true,
  schema: { type: 'object', properties, required: keys, additionalProperties: false } };

function parseResponse(data) {
  const invalid = () => { throw new ApiError('VISION_OUTPUT', 'GPT 正脸分析结果不完整，请重试', 502); };
  if (data?.status !== 'completed' || !Array.isArray(data.output)) invalid();
  const content = data.output.flatMap(item => item.content || []);
  if (content.some(c => c.type === 'refusal')) throw new ApiError('MODEL_REFUSAL', 'GPT 无法分析这张正脸照，请更换照片', 422);
  let raw;
  try { raw = JSON.parse(content.find(c => c.type === 'output_text')?.text); } catch { invalid(); }
  const results = {};
  for (const k of keys) {
    const item = raw?.[k];
    if (typeof item?.evidence !== 'string' || !item.evidence.trim() || item.evidence.length > 500) invalid();
    const level = guides[k].levels.find(l => l.label === item.label);
    if (!level && item.label !== null) invalid();
    results[k] = { label: item.label, value: level?.value ?? null, evidence: item.evidence.trim() };
  }
  return results;
}

let proxy;
async function analyzeFaceStyle(face, gender, settings, signal, request = fetch) {
  if (!settings?.apiKey) throw new ApiError('NOT_CONFIGURED','尚未配置 OpenAI 正脸分析服务',503);
  if (!face) throw new ApiError('INVALID_IMAGE','请提供正脸照片');
  const body = {
    model: settings.model, store: false,
    input: [{ role: 'user', content: [
      { type: 'input_text', text: prompt },
      { type: 'input_text', text: '前三张图各有五列。每项只和对应参照图比较，按五官相对脸幅的比例和线条判断，忽略裁切尺度。只输出最后一张待测图的三个结果。' },
      ...referenceContent(gender),
      { type:'input_text', text:'待测图' },
      { type: 'input_image', image_url: face, detail: 'high' }
    ] }],
    text: { format }
  };
  const timeout = AbortSignal.timeout(settings.timeout || 90000);
  const options = {
    method: 'POST', redirect: 'error', signal: AbortSignal.any([signal, timeout]),
    headers: { Authorization: 'Bearer ' + settings.apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  };
  if (process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy) {
    proxy ??= new EnvHttpProxyAgent();
    options.dispatcher = proxy;
  }
  try {
    const res = await request('https://api.openai.com/v1/responses', options);
    if (!res.ok) {
      if ([401,403].includes(res.status)) throw new ApiError('MODEL_AUTH','OpenAI 密钥或视觉模型权限不可用',503);
      if (res.status === 429) throw new ApiError('MODEL_BUSY','GPT 正脸分析暂时繁忙，请稍后重试',429);
      throw new ApiError('MODEL_UNAVAILABLE','GPT 正脸分析服务暂时不可用',502);
    }
    const data = await res.json();
    return { model: data?.model || settings.model, plan:'D2', results: parseResponse(data),
      inputTokens: data.usage?.input_tokens, outputTokens: data.usage?.output_tokens };
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (signal.aborted) throw new ApiError('CANCELLED','分析已取消',499);
    if (timeout.aborted) throw new ApiError('MODEL_TIMEOUT','GPT 正脸分析响应超时，请重试',504);
    throw new ApiError('MODEL_UNAVAILABLE','暂时无法连接 GPT 正脸分析服务',502);
  }
}

// Apply trusted fields before report validation and again when composing the final report.
function applyFaceStyle(details, results) {
  if (!details || !results) return;
  details.photoStyle = null;
  details.scaleEvidence = { ...details.scaleEvidence };
  for (const key of keys) {
    details[key] = results[key].value;
    details.scaleEvidence[key] = results[key].evidence;
  }
}
module.exports = { analyzeFaceStyle, applyFaceStyle };
