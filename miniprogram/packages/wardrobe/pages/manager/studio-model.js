const {normalizeFabrics} = require('../../../../shared/garment-fabrics');
const {groups, choices, colors, fabrics, sections, labels} = require('../../utils/garment-catalog');
function seasonClass(label) {
  return ({春:'spring',夏:'summer',秋:'autumn',冬:'winter',春秋:'spring-autumn',秋冬:'autumn-winter'})[label] || '';
}
function categoryOf(item) {
  if (['连衣裙','吊带裙','衬衫裙'].includes(item.subcategory)) return '裙装';
  if (['内衣','袜子','文胸'].includes(item.subcategory)) return '内衣及更多';
  return ({内搭:'上装',鞋子:'鞋',包包:'包'})[item.category] || item.category || '未分类';
}
function dateKey(date = new Date()) {
  return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
}
const lightCardTones = {红色:'#e5caba',粉色:'#ebd6ca',蓝色:'#d4d2cc',藏青:'#d4d2cc',棕色:'#d8cab5',驼色:'#e2d6c0',米白:'#e2d6c0',白色:'#e2d7be',黑色:'#d4cec4'};
const darkCardTones = require('../../../../shared/garment-dark-tones');
function catalog(state, today = dateKey()) {
  const night=state.settings?.night;
  const tones=night ? darkCardTones : lightCardTones;
  const lookDays = new Map();
  for (const row of state.calendar) {
    if (!row.date || row.date > today) continue;
    if (!lookDays.has(row.lookId)) lookDays.set(row.lookId,new Set());
    lookDays.get(row.lookId).add(row.date);
  }
  const usage = new Map();
  for (const look of state.looks) {
    for (const id of new Set(look.layers.map(layer=>layer.itemId).filter(Boolean))) {
      const use = usage.get(id) || {count:0, dates:new Set()};
      use.count++;
      for (const date of lookDays.get(look.id) || []) use.dates.add(date);
      usage.set(id,use);
    }
  }
  return state.items.map(item=>{
    const use = usage.get(item.id);
    const skipped=new Set(item.skippedLookDates || []);
    const lookDates=Array.from(use?.dates || []).filter(day=>!skipped.has(day));
    const dates = [...new Set([...(item.wornDates || []), ...lookDates])].filter(day=>day && day<=today).sort();
    const seasons = item.seasons?.length ? item.seasons : [item.season].filter(Boolean);
    const seasonLabel = seasons.includes('四季') || seasons.length === 4 ? '四季' : seasons.map(s=>s.replace('季','')).join('');
    const cardTone = tones[item.color] || (night ? '#2c2825' : '#ded5c4');
    const priceKnown = item.price != null && String(item.price).trim() !== '' && Number.isFinite(Number(item.price)) && Number(item.price)>=0;
    return {...item, fabric:normalizeFabrics(item.fabric).join(' · '), family:categoryOf(item), cardTone, seasonLabel, seasonClass:seasonClass(seasonLabel), priceKnown, costPerWear:priceKnown && dates.length ? '¥'+(item.price/dates.length).toFixed(2) : '—',
      incomplete:!item.subcategory || !item.color || !seasons.length, wearCount:dates.length, wornToday:dates.includes(today), inTodayLook:!!use?.dates.has(today), lastWorn:dates.pop() || '', lookCount:use?.count || 0};
  });
}
function filter(items, values, query='') {
  const needle=query.trim().toLowerCase();
  const result=items.filter(item=>{
    if (needle && ![item.id,item.number ? '#'+item.number : '',item.name,item.color,item.style,item.brand,item.tags,item.family,item.subcategory].join(' ').toLowerCase().includes(needle)) return false;
    for (const key of ['category','color','season','brand','fabric']) {
      const selected=values[key];
      if (!selected?.length) continue;
      const actual=key==='category' ? [item.family,item.subcategory,item.family+' / '+item.subcategory] : key==='season' ? [item.season,...(item.seasons || [])] : [].concat(item[key] || []).flatMap(v=>String(v).split(' · '));
      if (key==='season' && actual.includes('四季')) continue;
      if (!selected.some(value=>actual.includes(value))) return false;
    }
    return (!values.star || item.starred) && (!values.incomplete || item.incomplete) && (!values.name || String(item.name || '').toLowerCase().includes(values.name.trim().toLowerCase()));
  });
  const sort = values.sort || '最近添加';
  return result.sort((a,b)=>{
    if (sort.startsWith('价格')) {
      const known=i=>i.price!=null && String(i.price).trim()!=='' && Number.isFinite(Number(i.price));
      if(known(a)!==known(b))return known(a)?-1:1;
      return (Number(a.price || 0)-Number(b.price || 0))*(sort==='价格低→高'?1:-1);
    }
    if (sort.endsWith('穿')) return (b.wearCount-a.wearCount)*(sort==='最常穿'?1:-1);
    if (sort.endsWith('搭配')) return (b.lookCount-a.lookCount)*(sort==='最多搭配'?1:-1);
    return ((b.createdAt || 0)-(a.createdAt || 0))*(sort==='最近添加'?1:-1);
  });
}
function statistics(items, today = dateKey()) {
  const priced = items.filter(item=>item.priceKnown);
  const cutoff = new Date(today+'T12:00:00');
  cutoff.setDate(cutoff.getDate()-90);
  const idleBefore = dateKey(cutoff);
  return {
    total:items.length, average:priced.length ? '¥'+Math.round(priced.reduce((sum,i)=>sum+Number(i.price),0)/priced.length) : '待补充',
    wears:items.reduce((sum,item)=>sum+item.wearCount,0),
    added:items.filter(i=>i.createdAt && dateKey(new Date(i.createdAt)).slice(0,7)===today.slice(0,7)).length,
    idle:items.filter(i=>i.lastWorn ? i.lastWorn<=idleBefore : i.createdAt && dateKey(new Date(i.createdAt))<=idleBefore)
  };
}
function describe(item) {
  return sections.map(section => ({
    title:section.title,
    rows:Object.entries(section.fields).filter(([key]) => key !== 'sleeve' || !['下装','鞋','包','配饰'].includes(categoryOf(item))).map(([key,label]) => {
      let value = key==='fabric' ? normalizeFabrics(item.fabric).join(' · ') : item[key];
      if (key === 'category') value = item.category || item.subcategory ? [categoryOf(item),item.subcategory].filter(Boolean) : [];
      if (key === 'season' && item.seasons?.length) value = item.seasons;
      if (key === 'color' && item.colorShade?.family === item.color && item.colorShade?.name) value = item.colorShade.name;
      return {key,label,swatch:key === 'fabric' ? fabrics[String(value || '').split(' · ')[0]]?.[0] || '' : '',tone:key === 'color' ? colors[item.color] || '' : '',value:[].concat(value ?? []).join(' · ')};
    })
  }));
}
module.exports = {groups, colors, fabrics, choices, labels, seasonClass, categoryOf, catalog, statistics, filter, describe, dateKey};
