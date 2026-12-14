const test=require('node:test');
const assert=require('node:assert/strict');
const {preview}=require('../miniprogram/shared/sample-report');
const {view}=require('../miniprogram/packages/analysis/utils/report-v2');
const {validate}=require('../server/analysis/details');
const prompts=require('../server/styling/styling-prompts');
const {createJobs}=require('../server/analysis/jobs');

test('the female prompt and contract select the same nine styles and makeup fields',()=>{
 const female=prompts.render({profile:{gender:'女'}}).details;
 const male=prompts.render({profile:{gender:'男'}}).details;
 assert.match(female,/浪漫妩媚/);assert.doesNotMatch(female,/稳重绅士/);
 assert.match(female,/details.makeup/);assert.doesNotMatch(male,/details.makeup/);
 const d={...preview('women').analysis.details,styleIndex:8};
 assert.deepEqual(validate(d,{gender:'女'}).makeup,d.makeup);
 assert.throws(()=>validate(d,{gender:'男'}),{code:'INVALID_MODEL_OUTPUT'});
 assert.throws(()=>validate({...d,styleIndex:9},{gender:'女'}),{code:'INVALID_MODEL_OUTPUT'});
 assert.throws(()=>validate({...d,makeup:{...d.makeup,lips:''}},{gender:'女'}),{code:'INVALID_MODEL_OUTPUT'});
});

test('a new female job preserves its own style, evidence, makeup and wardrobe through the report',async()=>{
 const sample=preview('women');
 const jobs=createJobs(async()=>sample.analysis,{apiKey:'test',faceMock:{enabled:true,dataFile:'mock/Face检测数据.json'}});
 const owner={},job=jobs.create({profile:{...sample.profile,weight:110},images:{face:'test'}},owner,'women-report-test');
 let current;
 for(let i=0;i<40;i++){
  current=jobs.read(job.id,owner);
  if(current.status!=='running')break;
  await new Promise(resolve=>setTimeout(resolve,5));
 }
 assert.equal(current.status,'completed',JSON.stringify(current.error));
 const vm=view(current.report);
 assert.equal(vm.primaryStyle,'浪漫妩媚');
 assert.equal(vm.personalStyleEvidence.result,vm.primaryStyle);
 assert.equal(vm.radar.length,9);
 assert.equal(vm.radar.find(x=>x.selected).name,vm.primaryStyle);
 assert.equal(vm.makeup.parts.length,4);
 assert.ok(vm.groups.every(g=>g.diagram.includes('/women/')));
 assert.ok(vm.wardrobe.some(g=>g.name==='裙装'));
 assert.equal(vm.wardrobe.reduce((sum,g)=>sum+g.percent,0),100);
});

test('旧女性报告不按三项推算风格，不沿用旧编号或补造妆容',()=>{
 const r=preview('women');delete r.versions;delete r.analysis.details.makeup;
 r.personalStyleAudit={index:0,result:'稳重绅士',reason:'旧版本依据'};
 const vm=view(r);
 assert.equal(vm.legacyWomen,true);assert.equal(vm.primaryStyle,'待补充分析');
 assert.deepEqual(vm.radar.filter(x=>x.selected).map(x=>x.name),[]);assert.equal(vm.personalStyleEvidence,null);
 assert.equal(vm.makeup,null);assert.equal(vm.makeupGallery.length,4);
 assert.equal(vm.wardrobePlan.facts.length,0);
 const male=view(preview('men'));
 assert.equal(male.radar.length,6);assert.equal(male.women,false);
});

test('旧报告即使三项完整也不伪造女性风格和解析',()=>{
 const r=preview('women');delete r.versions;
 r.judgmentAudit={dimensions:['volume','curvature','dynamics'].map(id=>({id,result:1}))};
 const original=structuredClone(r);
 const vm=view(r);
 assert.equal(vm.styleStory,null);
 assert.ok(vm.radar.every(axis=>!axis.selected && axis.matches===undefined));
 assert.equal(require('../miniprogram/shared/guides/style-guide').view(r).unknown,true);
 assert.deepEqual(r,original);
});

test('the guides open the saved report or the selected unsaved preview',async t=>{
 let definition,url;
 const saved=preview('women');saved.id='demo-saved';
 global.Page=value=>{definition=value;};
 global.wx={
  getWindowInfo:()=>({windowWidth:390}),
  getStorageSync:key=>key==='yanchuang.reports.v1'?[saved]:null,
  navigateTo:value=>{url=value.url;},
  setNavigationBarTitle(){}
 };
 t.after(()=>{delete global.Page;delete global.wx;});
 function page(path){
  require('../miniprogram/packages/'+path+'/index');
  return {...definition,data:{...definition.data},setData(update){Object.assign(this.data,update);}};
 }
 const reportPage=page('analysis/pages/report-v2');
 for(const query of [{sample:'women'},{id:saved.id}]){
  reportPage.onLoad(query);
  assert.equal(reportPage.data.tabs.at(-1),'妆容');
  for(const handler of ['openStyleGuide','openColorGuide','openSeasonGuide','openWardrobeGuide']){
   reportPage[handler]();
   assert.ok(url.endsWith(query.id?'?id=demo-saved':'?sample=women'));
  }
  reportPage.toggleSection({currentTarget:{dataset:{kind:'makeup'}}});
  assert.match(url,/look-guide.*section=makeup$/);
 }
 const look=page('analysis/pages/look-guide');
 for(const section of ['hair','occasions','makeup']){
  look.onLoad({id:saved.id,section});
  assert.ok(look.data.guide.parts.every(x=>x.name&&x.text));
 }
});
