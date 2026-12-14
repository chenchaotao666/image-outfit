const {test}=require('node:test');
const assert=require('node:assert/strict');
const {sample,view}=require('../miniprogram/packages/analysis/utils/report-v2');
test('同一量感的历史报告和新报告只展示当前配置文案',()=>{
 const r=sample();r.mode='real';r.analysis.details.volume=1;
 const current=view(r).referenceStyles[0];
 r.analysis.details.scaleEvidence={volume:'历史照片依据'};
 r.judgmentAudit={dimensions:[{id:'volume',result:1,explanation:'旧结论',meaning:'旧解析',recommendation:'旧推荐'}]};
 const card=view(r).referenceStyles[0];
 assert.deepEqual(card,current);
 assert.equal(card.analysisCopy.highlight,'中大量感');
 assert.equal(card.clothingCopy.highlight,'中大廓形');
 assert.equal(card.explanation.split('中大量感').length,2);
 assert.match(card.fitNote,/肩线和衣长/);
});
test('量感未定档时显示配置中的补充说明',()=>{
 const r=sample();r.analysis.details.volume=null;
 r.analysis.details.scaleEvidence={volume:'旧依据'};
 const card=view(r).referenceStyles[0];
 assert.equal(card.selected,null);
 assert.match(card.explanation,/暂时无法确定/);
 assert.doesNotMatch(card.suggestion,/中廓形/);
});
