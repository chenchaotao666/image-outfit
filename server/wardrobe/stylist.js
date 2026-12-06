const {ApiError} = require('../contract');

// Apply explicit selection limits, not quantities in edits such as “换一件上衣”.
function selectionLimit(value) {
  const match=String(value || '').match(/(?:只(?:需要|想要|想|要|需)?(?:帮我)?(?:选(?:择)?|挑|留|保留|推荐|穿)?|总共(?:选)?|一共(?:选)?)\s*([1-8一二两三四五六七八])\s*(?:件|双|条|个)\s*(上衣|上装|下装|外套|鞋子?|包包?|配饰)?/);
  if(!match || /^[和与加、]/.test(value.slice(match.index+match[0].length)))return null;
  const count=Number(match[1]) || ({一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8})[match[1]];
  const category=({上衣:'上装',鞋子:'鞋',包包:'包'})[match[2]] || match[2];
  return {count,category};
}

async function suggest(body, config, fetcher = fetch, context) {
  if (!body || typeof body.question!=='string' || !body.question.trim() || body.question.length>500 ||
      !Array.isArray(body.items) || body.items.length>160) throw new ApiError('INVALID_DATA','请填写穿搭问题');
  if (!config.apiKey) throw new ApiError('NOT_CONFIGURED','尚未配置穿搭建议服务',503);
  const text=(value,limit)=>String(value || '').slice(0,limit);
  const directive=text(body.adjustment,200) || text(body.requirements,240);
  const limit=context && selectionLimit(directive);
  const items=body.items.filter(item=>item && typeof item.id==='string' && (!limit?.category || item.category===limit.category)).map(item=>({
    id:text(item.id,100), name:text(item.name,80), category:text(item.category,40), color:text(item.color,40),
    season:text(item.season,40), style:text(item.style,60), wearCount:Number(item.wearCount)||0,
    ...(context ? {occasion:text(item.occasion,70),temperature:text(item.temperature,50),thickness:text(item.thickness,30),subcategory:text(item.subcategory,30)} : {})
  }));
  const history=Array.isArray(body.history)?body.history.slice(-8).map(row=>({role:row?.role==='assistant'?'assistant':'user',content:text(row?.content,800)})):[];
  const system='你是私人衣橱助手小奇。根据实际衣物、偏好和对话，用简体中文简短回答。只返回 JSON 对象，字段 reply（正文）和 pieces（本套选中单品数组，每项含清单中的原始 id 和完整 name）。先选定最多8件衣物再说明搭配理由，正文推荐穿上的每件单品都必须出现在 pieces 中。被排除的衣物或备选方案不要放入 pieces。普通问答返回空数组。缺少衣物时明确说明。不推测实时天气。';
  const ids=new Set(items.map(i=>i.id));
  const validIds=value=>Array.isArray(value)?[...new Set(value.filter(id=>ids.has(id)))].slice(0,8):[];
  const locked=validIds(body.lockedIds);
  const picker=context ? {scene:text(body.scene,60),locked,previous:validIds(body.previousIds),...context} : undefined;
  if(limit && !items.length)return {reply:'衣柜里没有符合本次要求的单品。',itemIds:[],noMatch:true};
  const instruction=picker ? '用户最新的明确要求优先，包括件数、类别、排除项。仅在符合要求时保留 locked 手选单品和 previous 上次推荐。用户只想选单件时只返回该单件。按 picker.scene 选衣，场景、天气、偏好和报告仅供参考。没有具体要求时推荐完整搭配。'+(body.refine?'本次只调整用户要求的部分。':'换一套时优先替换上次推荐。')+'只返回符合要求的衣柜 ID，用一句话解释实际选择。' : '';
  let answer;
  try {
    const result=await fetcher(config.baseUrl+'/chat/completions',{method:'POST',redirect:'error',signal:AbortSignal.timeout(config.timeout),
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+config.apiKey},
      body:JSON.stringify({model:config.model,response_format:{type:'json_object'},max_tokens:1000,messages:[{role:'system',content:system+instruction},...history,{role:'user',content:JSON.stringify({picker,question:body.question,todaysOutfit:text(body.outfit,400),wardrobe:items,preference:text(body.preference,500)})}]})});
    if (!result.ok) throw Error('provider');
    answer=JSON.parse((await result.json()).choices[0].message.content);
    if(typeof answer.reply!=='string'||!answer.reply.trim())throw Error('empty');
  }catch{throw new ApiError('MODEL_UNAVAILABLE','暂时无法获取穿搭建议，请重试',503);}
  const allowed=new Set(items.map(item=>item.id));
  const selected=Array.isArray(answer.pieces) ? answer.pieces.map(piece=>{
    if (allowed.has(piece?.id)) return piece.id;
    if(picker)return null;
    const matches=items.filter(item=>item.name && item.name===piece?.name);
    return matches.length===1 ? matches[0].id : null;
  }) : Array.isArray(answer.itemIds) ? answer.itemIds : [];
  const retain=picker && !directive ? locked : [];
  const chosen=[...new Set([...retain,...selected])].filter(id=>allowed.has(id));
  const itemIds=chosen.slice(0,limit?.count || 8);
  if(picker && !itemIds.length)return {reply:'没有找到符合本次要求的单品。',itemIds,noMatch:true};
  const reply=limit ? '已选'+itemIds.length+'件：'+itemIds.map(id=>items.find(item=>item.id===id).name).join('、')+'。' : answer.reply.slice(0,3000);
  return {reply,itemIds};
}
module.exports={suggest};
