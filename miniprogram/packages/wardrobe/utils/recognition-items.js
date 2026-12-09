// Older recognition responses can describe the two shoes as separate items.
function shoeSide(item) {
  if (!/[鞋靴]/.test(item.label + item.category + item.subcategory)) return;
  const marker = /[（(]?([左右])(?:脚|足|边|侧|只|(?=[鞋靴]))[）)]?的?/;
  const match = marker.exec(item.label);
  if (match) return {side:match[1], label:item.label.replace(marker, '').trim()};
}

function pairShoes(items) {
  const remaining = items.slice();
  const result = [];
  while (remaining.length) {
    const item = remaining.shift();
    const side = shoeSide(item);
    const partnerIndex = side ? remaining.findIndex(other => {
      const partner = shoeSide(other);
      return partner && partner.side !== side.side && partner.label === side.label &&
        !(item.color && other.color && item.color !== other.color) &&
        !(item.subcategory && other.subcategory && item.subcategory !== other.subcategory);
    }) : -1;
    if (partnerIndex < 0) {
      result.push(item);
      continue;
    }
    const [other] = remaining.splice(partnerIndex, 1);
    const pair = {...item, label:side.label || item.subcategory || '鞋子'};
    delete pair.garmentBox;
    if (item.garmentBox && other.garmentBox) {
      const [left, top, right, bottom] = item.garmentBox;
      const b = other.garmentBox;
      pair.garmentBox = [Math.min(left,b[0]), Math.min(top,b[1]), Math.max(right,b[2]), Math.max(bottom,b[3])];
    }
    delete pair.outlines;
    if (item.outlines?.length && other.outlines?.length) {
      const outlines = [...item.outlines, ...other.outlines];
      if (outlines.length <= 6) pair.outlines = outlines;
    }
    result.push(pair);
  }
  return result;
}

const {normalizeFabrics} = require('../../../shared/garment-fabrics');
const {recognitionLabels} = require('./garment-catalog');
const garmentFields = Object.keys(recognitionLabels).filter(key => !['name','category','season'].includes(key));
const seasonNames = require('./closet-data').seasons.filter(s => s !== '四季');
function garmentSeasons(item) {
  for (const field of [item.seasons, item.season]) {
    const values = [field].flat().filter(v => typeof v === 'string')
      .flatMap(v => v.trim().split(/[、,，·/；;\s]+/));
    if (values.some(v => /^(四季|全年)(皆宜|适穿|通用)?$/.test(v))) return seasonNames;
    const compact = values.filter(v => /^(?:[春夏秋冬](?:季|天)?)+$/.test(v)).join('');
    const selected = seasonNames.filter(s => compact.includes(s[0]));
    if (selected.length) return selected;
  }
  // A lightweight short-sleeved tee has a useful summer default even without a season prediction.
  const shirt = [item.subcategory, item.name, item.label].filter(Boolean).join(' ');
  const shortSleeved = item.sleeve === '短袖' || (!item.sleeve && shirt.includes('短袖'));
  if (shortSleeved && /T恤|T-shirt/i.test(shirt) && item.thickness !== '厚' && !/加绒|加厚|保暖/.test(shirt)) return ['夏季'];
  if (item.category === '下装' && /裤/.test(shirt)) {
    if (/加绒|加厚|保暖/.test(shirt) || item.thickness === '厚') return ['冬季'];
    if (/短裤/.test(shirt) || item.thickness === '薄') return ['夏季'];
    if (/休闲裤|长裤|牛仔裤|西裤/.test(shirt)) return ['春季', '秋季'];
  }
  return [];
}

function recognitionPatch(current, item) {
  const patch = {};
  if (!current.name && item.label) patch.name = item.label;
  if (!current.category && item.category) patch.category = item.category;
  const family = name => ({内搭:'上装',鞋子:'鞋',包包:'包'})[name] || name;
  if (!current.subcategory && item.subcategory && (!current.category || family(item.category) === family(current.category))) patch.subcategory = item.subcategory;
  for (const key of garmentFields) {
    if (!current[key]?.length && item[key]?.length) patch[key] = item[key];
  }
  if (patch.fabric) {
    patch.fabric=normalizeFabrics(patch.fabric).slice(0,5).join(' · ');
    if (!patch.fabric) delete patch.fabric;
  }
  if (item.colorShade?.family === item.color && item.colorShade?.name && !current.colorShade &&
      (!current.color || current.color === item.color)) patch.colorShade = item.colorShade;
  const seasons = garmentSeasons(item);
  if (!current.season && !current.seasons?.length && seasons.length) {
    patch.seasons = seasons;
    patch.season = seasons.length === 4 ? '四季' : seasons[0];
  }
  return patch;
}

module.exports = { pairShoes, recognitionPatch, garmentSeasons };
