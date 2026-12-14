const {normalizePhotoStyle,photoIssue}=require('./photo-style');
const {curvatureEvidence}=require('./curvature-evidence');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../../config/llm-prompt');
const fields=['face','brows','eyes','nose','lips','chin'];
function load(){
 const dimensions=['面部量感','曲直感'].map(name=>{
  const file=path.join(root,'风格DNA/面部量感与曲直感',name+'-判断规则.json');
  const dimension=JSON.parse(fs.readFileSync(file,'utf8'));
  if(!dimension.version)throw Error(name+'规则缺少版本');
  return dimension;
 });
 const rules={version:[...new Set(dimensions.map(d=>d.version))].join('/'),dimensions};
 const evidence=JSON.parse(fs.readFileSync(path.join(root,'判断依据-文献与理论.json'),'utf8'));
 const dynamics=JSON.parse(fs.readFileSync(path.join(root,'风格DNA/造型动静/造型动静-推荐规则.json'),'utf8'));
 if(!dynamics.version||dynamics.outputMode!=='llm_guided'||dynamics.dimension!=='dynamics'||!dynamics.sourceIds?.length||dynamics.sourceIds.some(id=>!evidence.sources.some(s=>s.id===id))||!evidence.decisionGuidelines.some(g=>g.id===dynamics.guidelineId)||dynamics.fallback?.result!==null||dynamics.levels?.length!==5||dynamics.levels.some((l,i)=>l.value!==i||!l.label||!l.criterion||!l.recommendation))throw Error('造型动静规则无效');
 if(!rules.version||!Array.isArray(rules.dimensions)||rules.dimensions.length!==2)throw Error('风格判断规则缺失');
 const ids=new Set();
 for(const r of rules.dimensions){
  if(!['volume','curvature'].includes(r.id)||ids.has(r.id)||!r.ruleId)throw Error('风格分类规则模式无效');
  if(!Array.isArray(r.levels)||r.levels.length!==5||r.levels.some((l,i)=>l.value!==i||!['label','criterion','garmentLabel','recommendation'].every(key=>typeof l[key]==='string'&&l[key].trim()))||!['heading','garmentTitle','explanationTemplate'].every(key=>typeof r[key]==='string'&&r[key].trim()))throw Error('风格分类档位或文案缺失');
  if(r.id==='volume'&&r.levels.some(l=>!l.meaning?.trim()))throw Error('面部量感缺少档位解析');
  ids.add(r.id);
  if(!r.sourceIds?.length||r.sourceIds.some(id=>!evidence.sources.some(s=>s.id===id))||!evidence.decisionGuidelines.some(g=>g.id===r.guidelineId))throw Error('判断规则的文献引用无效');
  if(!r.inputFields?.length||r.inputFields.some(f=>!fields.includes(f))||!['logic','reason','recommendation','limits'].every(k=>typeof r[k]==='string'&&r[k].trim()))throw Error('判断规则缺少逻辑或边界');
 }
 return {rules,evidence,dynamics,hash:crypto.createHash('sha256').update(JSON.stringify({rules,evidence,dynamics})).digest('hex')};
}
function guidance(k){return {version:k.rules.version,dimensions:k.rules.dimensions,dynamics:k.dynamics,instruction:require('./styling-prompts').config.judgmentInstruction};}
function apply(analysis,geometry,k,{hasFacePhoto=false,faceStyle}={}){
 const d=analysis.details;if(!d)return null;
 d.scaleEvidence=d.scaleEvidence||{};
 const photo=hasFacePhoto ? normalizePhotoStyle(d.photoStyle) : null;
 d.photoStyle=photo;
 const gpt=hasFacePhoto && !!faceStyle;
 const mock=geometry?.mock?.enabled===true;
 const detected=geometry?.provider==='Face++'?fields
   .filter(field=>typeof geometry.classifications?.[field]==='string'&&!/暂未|未知|未识别/.test(geometry.classifications[field]))
   .map(field=>({field,value:geometry.classifications[field],source:'Face++',path:'geometry.classifications.'+field})):[];
 const dimensions=k.rules.dimensions.map(r=>{
  const curve=r.id==='curvature'?curvatureEvidence(geometry):null;
  const facts=mock||gpt?[]:detected.filter(f=>r.inputFields.includes(f.field));
  const evidence=typeof d.scaleEvidence[r.id]==='string'?d.scaleEvidence[r.id].trim():'';
  const metricIds=mock||gpt?[]:curve?.metricIds??(geometry?.metrics||[]).filter(m=>m.status==='available'&&Number.isFinite(m.value)).map(m=>m.id);
  const issue=gpt ? null : photoIssue(r,d[r.id],evidence,photo?.[r.id]);
  const level=issue?null:r.levels.find(l=>l.value===d[r.id]);
  const result=level?.value??null;
  const explanation=gpt?evidence:level?r.explanationTemplate.replace('{dimension}',r.id==='volume'?'面部量感':'面部曲直感').replace('{label}',level.label).replace('{evidence}',()=>evidence):issue||r.reason;
  d[r.id]=result;d.scaleEvidence[r.id]=level?evidence:explanation;
  return {id:r.id,ruleId:r.ruleId,basis:hasFacePhoto?'face_photo':null,photoObservations:photo?.[r.id]||null,
   status:level?'styling_reference':'insufficient_evidence',outputMode:'llm_guided',heading:r.heading,garmentTitle:r.garmentTitle,
   label:level?.label,garmentLabel:level?.garmentLabel,meaning:level?.meaning,facts,metricIds,logic:r.logic,result,explanation,
   recommendation:level?.recommendation||r.recommendation,limits:r.limits,
   guideline:k.evidence.decisionGuidelines.find(g=>g.id===r.guidelineId),sources:r.sourceIds.map(id=>k.evidence.sources.find(s=>s.id===id))};
 });
 const policy=k.dynamics,evidence=typeof d.scaleEvidence.dynamics==='string'?d.scaleEvidence.dynamics.trim():'';
 const modelResult=d.dynamics;
 const matched=hasFacePhoto && evidence && Number.isInteger(modelResult)
  ? policy.levels.find(level=>level.value===modelResult) : null;
 const result=matched?.value??null;
 const explanation=matched || (hasFacePhoto && modelResult===null && evidence) ? evidence : policy.fallback.explanation;
 d.dynamics=result;d.scaleEvidence.dynamics=explanation;
 dimensions.push({id:'dynamics',modelResult,ruleId:matched?'dynamics-level-'+result:'dynamics-insufficient',status:matched?'styling_reference':'insufficient_input',heading:policy.heading,garmentTitle:policy.garmentTitle,label:matched?.label,basis:hasFacePhoto?'face_photo':null,photoObservations:null,facts:[],metricIds:[],logic:policy.logic,result,explanation,recommendation:matched?.recommendation||policy.fallback.recommendation,limits:policy.limits,guideline:k.evidence.decisionGuidelines.find(g=>g.id===policy.guidelineId),sources:policy.sourceIds.map(id=>k.evidence.sources.find(s=>s.id===id))});
 if(gpt)for(const item of dimensions){
  item.provider='OpenAI';
  item.model=faceStyle.model;
  item.logic='GPT 根据本次正脸照直接判断，报告按档位读取配置文案。';
 }
 return {version:k.rules.version,dynamicsVersion:policy.version,hash:k.hash,evidenceVersion:k.evidence.version,dimensions};
}
module.exports={load,guidance,apply};
