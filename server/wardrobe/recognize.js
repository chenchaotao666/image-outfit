const { ApiError, image: validateImage } = require('../contract');
const { validOutlines } = require('./outlines');
const { pairShoes } = require('../../miniprogram/packages/wardrobe/utils/recognition-items');
const { colors, seasons } = require('../../miniprogram/packages/wardrobe/utils/closet-data');

const palette = colors.map(color => color.name);
const seasonNames = seasons.filter(name => name !== '四季');
const prompt = [
  '识别照片中清晰可见、可以单独录入衣橱的服饰。全身照逐件区分上衣、下装、鞋等，一双鞋算一件。',
  '只判断服饰本身的主色，忽略人物、背景和阴影。季节按款式与可见厚薄推断，可多选。',
  '根据用户提供的分类及子分类、颜色、季节列表选值；无法确定的字段用空字符串或空数组。',
  '返回 JSON 对象 {"items":[{"label":"上身蓝色短袖","category":"内搭","subcategory":"T恤","color":"蓝色","seasons":["夏季"]}]}。',
  'label 用简短中文标明每件的位置与外观，便于选择。同一单品只列一次，最多六件，无清晰服饰返回空列表。',
  '多件时每个 item 另附 outlines，用于裁出该件的可见像素。格式为多个闭合轮廓，每个轮廓是顺时针排列的 [x,y] 点数组。原图左上角是 [0,0]，右下角是 [1000,1000]。',
  '贴合领口、袖口、两腿空隙等真实边界，排除皮肤、背景和其它服饰，不要使用外接矩形。成对的鞋只输出一个 item，例如“白色休闲鞋”，左右鞋的轮廓都放在该 item 的 outlines 数组里。不同款的鞋分别列出。无法定位请返回空数组。'
].join('\n');

function validName(value) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 100;
}

function invalidOutput() {
  return new ApiError('INVALID_MODEL_OUTPUT', '服饰识别结果不完整，可手动填写', 502);
}

async function recognize(data, config, fetchImpl = fetch) {
  const image = validateImage(data?.image);
  const categories = data.categories;
  if (!Array.isArray(categories) || JSON.stringify(categories).length > 20000 ||
      !categories.every(c => validName(c?.name) && Array.isArray(c.children) && c.children.every(validName))) {
    throw new ApiError('INVALID_CATEGORIES', '衣橱分类格式无效');
  }
  if (!config.apiKey) throw new ApiError('NOT_CONFIGURED', '尚未配置服饰识别模型', 503);
  const catalog = categories.map(({ name, children }) => ({ name, children }));
  let response;
  try {
    response = await fetchImpl(config.baseUrl + '/chat/completions', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(Math.min(config.timeout, 30000)),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + config.apiKey },
      body: JSON.stringify({
        model: config.model, response_format: { type: 'json_object' }, thinking: { type: 'disabled' },
        temperature: 0, max_tokens: 4096,
        messages: [
          { role: 'system', content: prompt },
          { role: 'user', content: [
            { type: 'text', text: JSON.stringify({ categories: catalog, colors: palette, seasons: seasonNames }) },
            { type: 'image_url', image_url: { url: image } }
          ] }
        ]
      })
    });
  } catch {
    throw new ApiError('MODEL_UNAVAILABLE', '服饰识别暂时不可用，可手动填写', 503);
  }
  if (!response.ok) throw new ApiError('MODEL_UNAVAILABLE', '服饰识别服务暂时不可用', 502);
  let items;
  try {
    const choice = (await response.json()).choices?.[0];
    if (choice?.finish_reason !== 'stop') throw invalidOutput();
    items = JSON.parse(choice.message.content).items;
  } catch { throw invalidOutput(); }
  if (!Array.isArray(items) || items.length > 6) throw invalidOutput();
  return { items: pairShoes(items.map(item => {
    if (!validName(item?.label)) throw invalidOutput();
    const category = catalog.find(c => c.name === item.category);
    return {
      label: item.label.trim(), category: category?.name || '',
      ...(validOutlines(item.outlines) ? { outlines:item.outlines } : {}),
      subcategory: category?.children.includes(item.subcategory) ? item.subcategory : '',
      color: palette.includes(item.color) ? item.color : '',
      seasons: seasonNames.filter(name => Array.isArray(item.seasons) && item.seasons.includes(name))
    };
  })) };
}

module.exports = { recognize };
