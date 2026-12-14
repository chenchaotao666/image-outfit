const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {dimensions,observations,matchedTraits}=require('../../miniprogram/packages/analysis/utils/style-match');
const files={男:'男性个人风格-判断规则.json',女:'女性个人风格-判断规则.json'};
function load(gender){
 const root=path.resolve(__dirname,'../../config/llm-prompt');
 const file=gender==='女'?files.女:files.男;
 const config=JSON.parse(fs.readFileSync(path.join(root,'风格DNA/个人风格',file),'utf8'));
 const refs=JSON.parse(fs.readFileSync(path.join(root,'判断依据-文献与理论.json'),'utf8'));
 const names=require('../../miniprogram/shared/guides/style-catalog').names({profile:{gender}});
 if(!config.version||!config.rules?.length||config.fallback?.index!==null||config.sourceIds.some(id=>!refs.sources.some(s=>s.id===id)))throw Error('个人风格配置无效');
 if(!config.matchVersion||config.rules.length!==names.length)throw Error('个人风格目录不完整');
 for(const [index,r] of config.rules.entries()){
  if(!r.id||r.index!==index||names[index]!==r.label||!r.criterion||!r.distinguish)throw Error('个人风格规则无效');
  if(config.matchVersion==='visual-1')continue;
  for(const key of dimensions){
   const list=r.features?.[key];
   if(!Array.isArray(list)||!list.length)throw Error(r.label+'缺少判断条件 '+key);
  }
 }
 return {config,sources:config.sourceIds.map(id=>refs.sources.find(s=>s.id===id)),hash:crypto.createHash('sha256').update(JSON.stringify({config,refs})).digest('hex')};
}
// Height only calibrates the photo. Never infer a body type from height or weight.
function proportions(body,height){
 if(body?.status!=='available'||body.mock||body.heightCm!==height||!Number.isFinite(height)||height<=0||!Array.isArray(body.metrics))return null;
 const ratios={};
 for(const id of ['shoulder','torso','leg']){
  const metric=body.metrics.find(m=>m.id===id&&m.source==='photo_estimate'&&m.unit==='cm');
  if(!Number.isFinite(metric?.value)||metric.value<=0||metric.value>=height)return null;
  ratios[id]=Number((metric.value/height).toFixed(3));
 }
 return {source:'photo_estimate',relativeToHeight:ratios};
}
function candidates(policy,faceStyle,body,height){
 const values={};
 for(const key of dimensions){
  const item=faceStyle?.results?.[key];
  if(typeof item?.evidence==='string'&&item.evidence.trim())values[key]=item.value;
 }
 const traits=observations(values);
 if(policy.config.matchVersion==='visual-1'){
  const indices=Object.keys(traits).length>=2?policy.config.rules.map(r=>r.index):[];
  return {traits,primary:indices,eligible:indices};
 }
 const matches=policy.config.rules.map(({index,label,features})=>({
  index,label,matched:matchedTraits(features,traits)
 }));
 const eligible=matches.filter(m=>m.matched.length>=2);
 const best=Math.max(0,...eligible.map(m=>m.matched.length));
 const primary=eligible.filter(m=>m.matched.length===best).map(m=>m.index);
 return {traits,matches,primary,bodyReference:primary.length>1?proportions(body,height):null,
  eligible:eligible.map(m=>m.index)};
}
function apply(analysis,geometry={},policy,selection){
 const {config}=policy,d=analysis.details;
 const reason=typeof d.styleReason==='string'?d.styleReason.trim():'';
 const facts=geometry.provider==='Face++'&&geometry.status!=='unavailable'&&!(selection&&geometry.mock?.enabled)
  ? Object.entries(geometry.classifications||{}).filter(([field,v])=>
    ['face','chin','brows','eyes','nose','lips','one_part','two_part','three_part'].includes(field)
    &&typeof v==='string'&&v.trim()&&!/暂未|未知|未识别|无法|未检测|不可用|未提供|缺失|待补充|^(unknown|null|none|n\/a|无|[-—]+)$/i.test(v.trim()))
    .map(([field,value])=>({field,value,source:'Face++'})):[];
 const supported=selection?.primary.length ? selection.primary.includes(d.styleIndex) : facts.length>=2;
 const matched=Number.isInteger(d.styleIndex)&&reason&&supported?config.rules.find(r=>r.index===d.styleIndex):null;
 const r=matched||config.fallback;
 const secondary=matched&&d.secondaryStyleIndex!==r.index&&selection?.eligible.includes(d.secondaryStyleIndex)
  ? config.rules.find(rule=>rule.index===d.secondaryStyleIndex):null;
 if(selection||d.secondaryStyleIndex!=null)d.secondaryStyleIndex=secondary?.index??null;
 d.styleIndex=r.index;d.styleReason=matched?reason:r.reason;
 if(!matched && d.styleScores!=null)d.styleScores=null;
 return {version:config.version,hash:policy.hash,ruleId:matched?.id||'personal-style-insufficient',result:r.label,index:r.index,reason:d.styleReason,facts,logic:config.logic,limits:config.limits,sources:policy.sources,
  matchVersion:config.matchVersion,selection,secondary:secondary?{index:secondary.index,label:secondary.label}:null};
}
module.exports={load,apply,candidates};
