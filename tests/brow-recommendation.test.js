const {test}=require('node:test');
const assert=require('node:assert/strict');
const {view}=require('../miniprogram/packages/analysis/utils/brow-recommendation');
test('feature utilities resolve transitive dependencies from their relocated package',()=>{
 for(const name of ['analysis','api','report-reference','report-assessment']) require('../miniprogram/packages/analysis/utils/'+name);
 const model=require('../miniprogram/packages/analysis/utils/report-v2');assert.ok(model.view(model.sample()).browRecommendation.name);
});
test('brow styling uses detection and configured fallback independently of model output',()=>{
 const {sample}=require('../miniprogram/packages/analysis/utils/report-v2');
 const {validate}=require('../server/analysis/details');
 const {apply}=require('../server/styling/brows');
 const rules=require('../config/llm-prompt/形象DNA/眉型推荐/眉型推荐-推荐规则.json');
 const raw=sample().analysis.details;
 delete raw.browAdvice;
 raw.browRecommendation={name:'模型眉型',steps:[]};
 const analysis={details:validate(raw)};
 assert.equal(analysis.details.browRecommendation,undefined);
 for(const [brows,plan] of Object.entries(rules['原眉画法'])){
  for(const [face,adjustment] of Object.entries(rules['脸型调整'])){
   apply(analysis,{provider:'Face++',classifications:{brows,face}});
   assert.deepEqual(analysis.details.browRecommendation,{name:plan['推荐眉型'],steps:plan['三步画法'],reason:plan['推荐理由']+adjustment,adjustment,source:'rules'});
  }
 }
 apply(analysis,{provider:'Face++',raw:{features:{eyebrow:{eyebrow_type:'raise_eyebrows'}}}});
 assert.equal(analysis.details.browRecommendation.reason,rules['原眉画法']['上挑眉']['推荐理由']);
 apply(analysis,{provider:'Face++',classifications:{face:'方形脸'}});
 assert.equal(analysis.details.browRecommendation.reason,rules['默认方案']['推荐理由']);
});
test('brow card preserves original face evidence and does not invent legacy recommendation reasons',()=>{
 const report={face:'旧名称',mode:'ai',analysis:{face:{label:'偏长椭圆脸',observations:['纵向线条明显'],limitations:['俯仰影响']},details:{browAdvice:'保持自然平直眉形，修剪杂毛；眉尾略收。'}}};
 const card=view(report);
 assert.equal(card.faceLabel,'偏长椭圆脸');assert.equal(card.name,'自然平直眉形');
 assert.deepEqual(card.observations,['纵向线条明显']);assert.equal(card.steps.length,2);
 assert.match(card.reason,/未单独记录/);
 report.analysis.details.browAdvice='不推荐剑眉。保留自然眉峰。';assert.equal(view(report).name,'自然眉型整理');
 report.analysis.details.browRecommendation={name:'柔和弯眉',reason:'保留已有眉峰',steps:['梳理眉头','清理杂毛','整理眉尾']};
 assert.equal(view(report).name,'柔和弯眉');assert.equal(view(report).reason,'保留已有眉峰');
});

test('opening a saved Face++ report refreshes old brow advice from its recorded detection',()=>{
 const report={mode:'ai',geometry:{provider:'Face++',classifications:{face:'方形脸',brows:'粗眉'}},
  analysis:{face:{label:'方形脸'},details:{browRecommendation:{name:'微挑自然眉',steps:[]}}}};
 const card=view(report);
 assert.equal(card.name,'自然毛流眉');
 assert.equal(card.adjustment,require('../config/llm-prompt/形象DNA/眉型推荐/眉型推荐-推荐规则.json')['脸型调整']['方形脸']);
 assert.equal(card.steps.length,3);
 assert.equal(card.ruleBased,true);
 assert.equal(report.analysis.details.browRecommendation.name,'微挑自然眉');
});
