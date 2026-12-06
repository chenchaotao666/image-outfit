const {categoryOf, dateKey} = require('./studio-model');

const preferenceGroups = [
  {key:'styles', label:'喜欢的风格', options:['简约','通勤','休闲','甜美','复古','街头','运动','文艺','轻奢']},
  {key:'scenes', label:'常见场景', options:['通勤办公','约会','度假旅行','居家','运动健身','聚会派对']},
  {key:'colors', label:'偏好色系', options:['黑白灰','大地色','莫兰迪','奶油色系','亮色活力','冷色调','白色','蓝色']}
];

function dailyView(state, now = new Date()) {
  const date = dateKey(now);
  const stored = state.dailyOutfits?.[date] || {};
  const planned = state.calendar.filter(e=>e.date===date).map(e=>state.looks.find(l=>l.id===e.lookId)).find(l=>l?.layers.some(p=>state.items.some(i=>i.id===p.itemId)));
  const seed = Number(date.replace(/-/g,'')) + (stored.round || 0);
  const ranked = (family) => {
    const choices = state.items.filter(i=>categoryOf(i)===family);
    if (!choices.length) return null;
    const prefs = state.profile.preferences || {};
    const matches = choices.filter(i=>[...(prefs.styles || []),...(prefs.colors || [])].some(v=>[i.color,i.style].join(' ').includes(v)));
    return (matches.length ? matches : choices)[seed % (matches.length || choices.length)];
  };
  const top=ranked('上装'), bottom=ranked('下装'), dress=ranked('裙装');
  const base = (dress && (!top || !bottom || seed%3===0) ? [dress] : [top,bottom]).concat(ranked('外套'),ranked('鞋')).filter(Boolean);
  if (!base.length && state.items.length) base.push(state.items[seed%state.items.length]);
  const available = ids=>[...new Set(ids)].map(id=>state.items.find(i=>i.id===id)).filter(Boolean);
  const saved = available(stored.itemIds || []);
  const scheduled = available((planned?.layers || []).map(p=>p.itemId));
  const items = saved.length ? saved : scheduled.length && !stored.ignorePlan ? scheduled : base;
  const signature = items.map(i=>i.id).join('|');
  const matched = state.looks.find(l=>l.id===stored.lookId || (!stored.itemIds && l.id===planned?.id));
  const look = matched && signature===available(matched.layers.map(p=>p.itemId)).map(i=>i.id).join('|') ? matched : null;
  return {date, label:(now.getMonth()+1)+'月'+now.getDate()+'日 周'+'日一二三四五六'[now.getDay()],
    items, layers:look?.layers || dailyLayers(items), signature, lookId:look?.id || '', planned:!!planned && look?.id===planned.id,
    ai:stored.aiSignature===signature && !!signature, explanation:stored.aiSignature===signature?stored.explanation || '':'',
    worn:!!signature && (stored.wornSignatures || [stored.wornSignature]).includes(signature), vote:stored.votes?.[signature] || '',
    name:look?.name || (items.length ? items.slice(0,2).map(i=>i.name).join(' × ') : ''), round:stored.round || 0};
}

function dailyLayers(items) {
  const patterns = {
    1:[[10,4,80,92]],
    2:[[4,4,47,92],[50,6,45,88]],
    3:[[6,3,48,50],[6,50,48,48],[59,15,34,72]],
    4:[[6,3,48,48],[5,48,50,50],[60,6,31,42],[61,55,31,38]]
  };
  const grid = patterns[items.length];
  return items.map((item,i)=>{
    const [x,y,width,height] = grid?.[i] || [(i%3)*33,Math.floor(i/3)*33,33,33];
    return {id:'daily-'+item.id,itemId:item.id,image:item.image,title:item.name,category:item.category,subcategory:item.subcategory,x,y,width,height};
  });
}

function library(state, history) {
  const seen = new Set(state.looks.map(l=>l.tryOnId).filter(Boolean));
  const dates = new Map();
  for(const e of state.calendar){if(!dates.has(e.lookId))dates.set(e.lookId,new Set());dates.get(e.lookId).add(e.date);}
  return [...state.looks.map(l=>({...l,key:'look-'+l.id,kind:'look',ai:!!(l.tryOnId || l.dailyDate || l.stylistMessageId),wears:dates.get(l.id)?.size || 0})),
    ...history.filter(r=>!seen.has(r.id)).map(r=>({...r,key:'image-'+r.id,kind:'image',ai:true,tryOnId:r.id,
      name:r.title || 'AI 穿搭',layers:r.layers || [],favorite:!!r.starred,wears:0}))].sort((a,b)=>(b.createdAt || 0)-(a.createdAt || 0));
}
function prefsForEdit(values) {
  return preferenceGroups.map(group=>({...group,options:[...new Set([...group.options,...(values[group.key] || [])])].map(name=>({name,on:!!values[group.key]?.includes(name)}))}));
}
module.exports={dailyView,dailyLayers,library,prefsForEdit};
