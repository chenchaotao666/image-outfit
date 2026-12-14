const {test}=require('node:test');const assert=require('node:assert/strict');
const judgment=require('../server/styling/style-judgment');const {sample,view}=require('../miniprogram/packages/analysis/utils/report-v2');
test('supported model classifications and evidence reach the configured report cards',()=>{
 const k=judgment.load(),r=sample();r.mode='ai';r.analysis.details.volume=1;r.analysis.details.curvature=4;
 r.geometry={provider:'Face++',classifications:{face:'圆形脸',brows:'粗眉',eyes:'大眼',chin:'圆下巴'}};
 r.analysis.details.scaleEvidence={volume:'粗眉、大眼的视觉分量较突出，结合圆形脸轮廓，整体偏中大量感。',curvature:'圆形脸、圆下巴，照片观察到眼睑弧线明显、唇缘弧线明显，整体圆润。'};
 r.analysis.details.photoStyle={volume:{eyes:'大',brows:'大'},curvature:{outline:'曲',eyes:'曲',lips:'曲'}};
 r.judgmentAudit=judgment.apply(r.analysis,r.geometry,k,{hasFacePhoto:true});
 assert.equal(r.analysis.details.volume,1);assert.equal(r.analysis.details.curvature,4);
 for(const d of r.judgmentAudit.dimensions.filter(x=>x.id!=='dynamics')){assert.equal(d.facts.length,4);assert.ok(d.sources.every(s=>s.url.startsWith('https://')));assert.ok(d.logic);assert.equal(d.status,'styling_reference');}
 const cards=require('../miniprogram/packages/analysis/utils/report-reference').view(r,[],[]).referenceStyles;
 assert.equal(cards[0].label,'中大量感');assert.doesNotMatch(cards[0].explanation,/粗眉/);
 assert.equal(cards[1].label,'曲线感');assert.equal(cards[1].heading,'你的面部曲直感为');assert.equal(cards[1].selected,4);
 assert.equal(cards[1].suggestion,require('../config/llm-prompt/风格DNA/面部量感与曲直感/曲直感-展示文案.json').levels[4].male.recommendation);
 assert.equal(cards[0].garmentItems[cards[0].selected],'中大廓形');
 assert.equal(judgment.load().hash,k.hash);
});
test('missing provider observations do not become face facts',()=>{
 const r=sample();const audit=judgment.apply(r.analysis,{provider:'other',classifications:{face:'圆脸'}},judgment.load());
 assert.deepEqual(audit.dimensions[0].facts,[]);assert.equal(audit.dimensions[0].result,null);
});

test('missing evidence and invalid model values stay null instead of becoming a default middle level',()=>{
 const g=require('../config/mock/Face检测数据.json').geometry,k=judgment.load();
 for(const value of [null,undefined,-1,5,'2',2]){
  const a={details:{volume:value,curvature:value,scaleEvidence:{}}};
  judgment.apply(a,g,k);assert.equal(a.details.volume,null);assert.equal(a.details.curvature,null);
 }
 const a={details:{volume:0,curvature:0,scaleEvidence:{volume:'多个五官视觉分量较突出。',curvature:'轮廓转折偏清晰。'}}};
 judgment.apply(a,g,k);assert.equal(a.details.volume,null);assert.equal(a.details.curvature,null);
 const empty={details:{volume:1,curvature:1,scaleEvidence:{volume:'模型描述',curvature:'模型描述'}}};
 judgment.apply(empty,{},k);assert.equal(empty.details.volume,null);assert.equal(empty.details.curvature,null);
});

test('volume silhouettes agree across the report and legacy recommendations',()=>{
 const r=sample(),rule=judgment.load().rules.dimensions.find(x=>x.id==='volume');
 r.profile.gender='';
 for(const field of ['meaning','recommendation'])assert.equal(new Set(rule.levels.map(l=>l[field])).size,5);
 for(const level of rule.levels){
  r.analysis.details.volume=level.value;
  r.judgmentAudit={dimensions:[{id:'volume',result:level.value,label:level.label,explanation:'原始依据',garmentTitle:'适合你的服装廓形',garmentLabel:'中大号细节',recommendation:'旧建议'}]};
  const v=view(r),card=v.referenceStyles[0],row=v.styleCombination.rows[0];
  assert.equal(card.explanation,rule.display.analysis.replace('{label}',level.label).replace('{meaning}',level.meaning));
  assert.equal(card.meaning,level.meaning);
  assert.equal(row.value,level.garmentLabel);
  assert.equal(row.label,rule.garmentTitle);
  assert.equal(row.advice,card.suggestion);
  assert.equal(card.suggestion,level.recommendation);
  assert.equal(card.clothingCopy.before+card.clothingCopy.highlight+card.clothingCopy.after,rule.display.clothing.replace('{garmentLabel}',level.garmentLabel).replace('{recommendation}',level.recommendation));
 }
});

test('photo volume requires distinct observations and preserves abstentions',()=>{
 const k=judgment.load();
 function decide(parts,volume,evidence='照片中的五官大小和分布。'){
  const a={details:{volume,photoStyle:{volume:parts},scaleEvidence:{volume:evidence}}};
  return judgment.apply(a,{},k,{hasFacePhoto:true}).dimensions[0];
 }
 for(const parts of [{},{eyes:'大'},{eyes:'大',brows:'大'},{eyes:'大',nose:'小'}])
   assert.equal(decide(parts,0).result,null);
 for(const [level,parts] of [[0,{eyes:'大',nose:'大'}],[1,{eyes:'大',nose:'中'}],
   [2,{eyes:'中',nose:'中'}],[2,{eyes:'大',nose:'小'}],[3,{eyes:'小',lips:'中'}],[4,{eyes:'小',lips:'小'}]])
   assert.equal(decide(parts,level).result,level);
 assert.equal(decide({},null,'相邻两档难以区分').explanation,'相邻两档难以区分');
});

test('volume prompt uses valid same-provider lengths and ignores unrelated measurements',()=>{
 const g=structuredClone(require('../config/mock/Face检测数据.json').geometry);
 const {volumeEvidence}=require('../server/styling/volume-evidence');
 const get=id=>g.metrics.find(m=>m.id===id);
 const e=volumeEvidence(g);
 assert.equal(Object.values(e.relativeRatios).filter(Number.isFinite).length,8);
 assert.equal(e.relativeRatios.眼宽与颧宽比,Number((get('eyes.eyes.eye_width').value/get('outline.face.zygoma_length').value).toPrecision(4)));
 assert.ok(require('../server/styling/styling-prompts').render({geometry:g}).details.includes('量感专用资料：'+JSON.stringify({relativeRatios:e.relativeRatios})));
 get('outline.face.zygoma_length').value=0;
 get('lips.mouth.lip_thickness').unit='degree';
 get('eyes.eyes.eye_height').status='unavailable';
 get('brows.eyebrow.brow_thick').value=Infinity;
 assert.ok(Object.values(volumeEvidence(g).relativeRatios).every(x=>x===null));
 assert.equal(volumeEvidence({provider:'other'}),null);
});
