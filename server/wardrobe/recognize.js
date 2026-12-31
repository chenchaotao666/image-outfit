const { ApiError, image: validateImage } = require('../contract');
const { validOutlines, validBox } = require('./outlines');
const { pairShoes, garmentSeasons } = require('../../miniprogram/packages/wardrobe/utils/recognition-items');
const { colors } = require('../../miniprogram/packages/wardrobe/utils/closet-data');

const { choices, recognitionLabels, commonSizes } = require('../../miniprogram/packages/wardrobe/utils/garment-catalog');
const legacyColors = colors.map(color => color.name);
const visualFields = Object.keys(recognitionLabels).filter(key => choices[key] && !['season','color'].includes(key));
const multiFields = new Set(['fabric', 'style', 'occasion']);
const attributeOptions = Object.fromEntries(visualFields.map(key => [key, choices[key]]));

const {normalizeFabrics} = require('../../miniprogram/shared/garment-fabrics');
function recognizedFabrics(item, labelText) {
  const selected = normalizeFabrics([].concat(item.fabric || [], item.material || []));
  if (!selected.length) {
    const name = String(item.name || item.label || '');
    const texture = ['马海毛','长绒毛','圈圈毛','粗针织','细针织','毛绒','针织','牛仔','翻毛皮','漆皮','皮草','蕾丝','雪纺','毛呢','网纱'].find(v=>name.includes(v));
    if (texture) selected.push(...normalizeFabrics(texture));
  }
  const components = labelText.toLowerCase().replace(/\d+(?:[.,]\d+)?\s*[%％]/g, ' ').split(/[\s、,，/；;:：]+/).filter(Boolean);
  selected.push(...normalizeFabrics(components, false));
  return [...new Set(selected)].slice(0,5);
}
const prompt = [
  'fabric 只能使用候选表中的 21 种材质，保持名称原样。带 / 的名称是一个完整选项，不能拆分。皮革、牛皮等归为皮质，麂皮归为翻毛皮，真丝归为丝绸/丝光棉。明确识别到候选范围外的材质填其它；无法判断时留空，不把未知当作其它。',
  '识别照片中清晰可见、可以单独录入衣橱的服饰。全身照逐件区分上衣、下装、鞋等，一双鞋算一件。',
  '只判断服饰本身的主色，忽略人物、背景和阴影。季节按款式与可见厚薄推断，可多选。',
  '裤装根据裤长、厚薄给出适穿季节。裤装不填写袖长。',
  '逐件检查 name 名称、category、subcategory、color、seasons（用数组逐项返回，如 ["春季","夏季"]）、fabric 材质或纹理、pattern 图案、fit 版型、length 衣长、sleeve 袖长、thickness 厚薄、style 风格、occasion 适用场景。从附带的选项中选值。fabric、style、occasion 是数组，最多五项，其他外观字段是单个选项。',
  '从纽扣、织纹、轮廓等可见依据判断。短袖T恤等基础款也要单独检查表面织纹，可辨的平纹针织、罗纹或汗布统一在 fabric 填“毛线/针织”。材质优先采用清晰的成分标签。无标签时综合织纹、光泽、垂感、厚薄及款式，从完整 fabric 候选表中推荐最可能的一项。不能仅凭颜色或裤型指定面料，不推测成分比例。鞋包等不适用的衣长、袖长、版型留空。能从款式和厚薄合理估算适穿温度时给 temperature 为摄氏整数数组 [最低,最高]，否则为空。风格、季节、场景是穿搭建议。',
  '把该件吊牌或水洗标上实际读到的属性抄入 labelText，没有清晰文字则留空。brand 和 size 仅在标签或清晰标记中读到时填写。尺码优先匹配 sizes，标签上的其他尺码可按原文填写。照片估计的材质只写入 fabric，不写入 labelText。不要猜测购物或个人信息。无法判断的值留空。仅输出 {"items":[...]} 格式的 JSON 对象。',
  '按新版衣物详情字段逐项检查每件单品。name 是可直接保存的简短衣名，用颜色、纹理和款式命名，不在名称中写照片上的方位。color 取所给的标准色系；另在 shade 写照片中可辨的具体中文色名，例如红色系的紫红色。无需细分时留空。',
  'tags 为 0 至 5 个短标签，描述该件可直接看见的细节，如圆领、纽扣门襟、褶裥。不要声称主人常穿或喜爱。styleNote 是“小奇建议”，用一两句话针对该件给出具体配色或搭配建议。购买价格、日期、收纳、穿着次数及每穿成本不从照片推断。',
  '同一单品只列一次，最多六件，无清晰服饰返回空列表。',
  '每件衣物都要定位。先从整张照片独立估计 garmentBox=[左,上,右,下]，范围 0–1000。外框包括完整可见衣物：短袖包括两袖、两肩和下摆；成对鞋包括两只。然后检查轮廓是否覆盖同一衣物。',
  '多件时每个 item 另附 outlines，用于裁出该件的可见像素。格式为多个闭合轮廓，每个轮廓是顺时针排列的 [x,y] 点数组。原图左上角是 [0,0]，右下角是 [1000,1000]。',
  '贴合领口、袖口、两腿空隙等真实边界，排除皮肤、背景和其它服饰，不要使用外接矩形。成对的鞋只输出一个 item，例如“白色休闲鞋”，左右鞋的轮廓都放在该 item 的 outlines 数组里。不同款的鞋分别列出。无法定位请返回空数组。'
].join('\n');

function validName(value) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 100;
}

function visualAttributes(item) {
  const result = {};
  const labelText = typeof item.labelText === 'string' ? item.labelText.trim().slice(0, 300) : '';
  for (const key of visualFields) {
    if (key === 'fabric') {
      const fabrics = recognizedFabrics(item, labelText);
      if (fabrics.length) result.fabric = fabrics.join(' · ');
      continue;
    }
    const options = attributeOptions[key];
    const values = Array.isArray(item[key]) ? item[key] : typeof item[key] === 'string' ? item[key].split(/[、,，·]/) : [];
    const selected = [...new Set(values.filter(v => typeof v === 'string').map(v => v.trim()).filter(v => options.includes(v)))];
    if (selected.length) result[key] = multiFields.has(key) ? selected.slice(0, 5).join(' · ') : selected[0];
  }
  if (Array.isArray(item.tags)) {
    const tags = [...new Set(item.tags.filter(v => typeof v === 'string').map(v => v.trim())
      .filter(v => v && v.length <= 16 && !/未知|不详|无法|不确定|待补充|^无$/.test(v)))].slice(0,5);
    if (tags.length) result.tags = tags;
  }
  const note = typeof item.styleNote === 'string' ? item.styleNote.trim().replace(/^小[奇素]建议[：:]\s*/, '') : '';
  if (note && note.length <= 240 && !/^(?:未知|不详|暂无|待补充|无)$/.test(note)) result.styleNote = note;
  const range = item.temperature;
  if (Array.isArray(range) && range.length === 2 && range.every(Number.isInteger) &&
      range[0] >= -50 && range[1] <= 65 && range[0] < range[1]) result.temperature = range[0] + '°C ~ ' + range[1] + '°C';
  for (const key of ['brand', 'size']) {
    if (typeof item[key] !== 'string') continue;
    const value = item[key].trim();
    if (value && value.length <= 40 && labelText.toLowerCase().includes(value.toLowerCase()) && !/未知|不详|无法|不确定|未识别|看不清|^(?:无|无品牌|无尺码|不明|unknown|null|none|n\/a)$/i.test(value)) result[key] = value;
  }
  return result;
}

function invalidOutput() {
  return new ApiError('INVALID_MODEL_OUTPUT', '服饰识别结果不完整，可手动填写', 502);
}

async function recognize(data, config, fetchImpl = fetch) {
  return recognizeItems(data, config, fetchImpl, prompt);
}

// Reference photos need searchable clothing attributes, without cutout polygons.
function referenceCatalog() {
  const {groups} = require('../../miniprogram/packages/wardrobe/utils/garment-catalog');
  return ['上装','下装','外套','裙装'].map(name => ({name, children:groups[name]}));
}

async function recognizeReference(image, config, fetchImpl = fetch) {
  const categories = referenceCatalog();
  const instruction = [
    '只识别画面中同一位主要人物清楚可见的上装、下装、外套、裙装。多人无法确定主体则返回空列表。',
    '外套与可见内搭分别记录，内搭归上装。连衣裙、连体裤归裙装，不拆成上下装。遮挡看不清时不要猜。',
    '每件返回 name、category、subcategory、color、shade、seasons、fabric、pattern、fit、length、sleeve、thickness、temperature、style、occasion、tags。',
    '分类和属性严格使用候选值。color 为单品主色，shade 可写具体色名。seasons、fabric、style、occasion、tags 用数组，每项最多五个值。材质选项中带 / 的名称不可拆分。tags 为可见细节短词。下装不填袖长。未知留空。',
    '根据单品款式和可见厚薄估算适穿温度，temperature 返回摄氏整数数组 [最低,最高]，无法合理估算时返回空数组。',
    '只输出 JSON 对象 {"items":[]}，最多六件。'
  ].join('\n');
  return recognizeItems({image, categories, catalogVersion:2}, config, fetchImpl, instruction);
}

async function recognizeItems(data, config, fetchImpl, instruction) {
  const image = validateImage(data?.image);
  const categories = data.categories;
  if (!Array.isArray(categories) || JSON.stringify(categories).length > 20000 ||
      !categories.every(c => validName(c?.name) && Array.isArray(c.children) && c.children.every(validName))) {
    throw new ApiError('INVALID_CATEGORIES', '衣橱分类格式无效');
  }
  if (!config.apiKey) throw new ApiError('NOT_CONFIGURED', '尚未配置服饰识别模型', 503);
  const palette = data.catalogVersion === 2 ? choices.color : [...new Set([...legacyColors, ...choices.color])];
  const catalog = categories.map(({ name, children }) => ({ name, children }));
  let response;
  try {
    response = await fetchImpl(config.baseUrl + '/chat/completions', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(Math.min(config.timeout, 85000)),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + config.apiKey },
      body: JSON.stringify({
        model: config.model, response_format: { type: 'json_object' }, thinking: { type: 'disabled' },
        temperature: 0, max_tokens: 6144,
        messages: [
          { role: 'system', content: instruction },
          { role: 'user', content: [
            { type: 'text', text: JSON.stringify({ categories: catalog, colors: palette, seasons: choices.season, sizes:commonSizes, detailFields:recognitionLabels, ...attributeOptions }) },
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
  return normalizeItems(items, catalog, palette, data.catalogVersion);
}

function normalizeItems(items, catalog, palette, version) {
  if (!Array.isArray(items) || items.length > 6) throw invalidOutput();
  return { items: pairShoes(items.map(item => {
    const name = validName(item?.name) ? item.name : item?.label;
    if (!validName(name)) throw invalidOutput();
    const category = catalog.find(c => c.name === item.category);
    const visual = visualAttributes(item);
    if (['下装','鞋','鞋子','包','包包','配饰'].includes(category?.name)) delete visual.sleeve;
    const color = version === 2 && item.color === '米色' ? '米白' : item.color;
    if (palette.includes(color) && typeof item.shade === 'string') {
      const name = item.shade.trim();
      if (name !== color && /^[\u3400-\u9fff]{1,8}(?:色|红|蓝|白|黑|灰|绿|黄|紫|棕|粉|橙)$/.test(name))
        visual.colorShade = {family:color,name};
    }
    return {
      ...visual, label: name.trim(), category: category?.name || '',
      ...(validBox(item.garmentBox) ? {garmentBox:item.garmentBox} : {}),
      ...(validOutlines(item.outlines) ? { outlines:item.outlines } : {}),
      subcategory: category?.children.includes(item.subcategory) ? item.subcategory : '',
      color: palette.includes(color) ? color : '',
      seasons: garmentSeasons(item)
    };
  })) };
}

function normalizeReference(items) {
  return normalizeItems(items, referenceCatalog(), choices.color, 2).items;
}

module.exports = { recognize, recognizeReference, normalizeReference, referenceCatalog };
