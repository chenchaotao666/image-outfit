const test = require('node:test');
const assert = require('node:assert/strict');
const { createJobs } = require('../server/analysis/jobs');
const { analyze } = require('../server/providers/deepseek');
const { analyzeFaceStyle } = require('../server/providers/openai-face-style');
const { geometry, analysis } = require('./风格DNA/测试数据.cjs');
const { view } = require('../miniprogram/packages/analysis/utils/report-reference');

const config = { apiKey:'offline', model:'test', baseUrl:'https://example.invalid', timeout:5000,
  openAIVision:{ apiKey:'offline', model:'gpt-5.4' } };
const labels = {
  volume:{ label:'中小量感', evidence:'眼唇较小，留白较多。' },
  curvature:{ label:'中偏曲', evidence:'下颌和眼睑弧线柔和。' },
  dynamics:{ label:'中偏静', evidence:'整体平缓，局部走势有起伏。' }
};
function reply(data) {
  return { ok:true, json:async()=>({status:'completed',model:'gpt-test',output:[
    {type:'message',content:[{type:'output_text',text:JSON.stringify(data)}]}]}) };
}

test('one GPT request per report, DeepSeek repair cannot override the three labels', async () => {
  let visionCalls=0, reportCalls=0;
  const vision = (face,gender,settings,signal)=>analyzeFaceStyle(face,gender,settings,signal,async(url,options)=>{
    visionCalls++;
    assert.equal(url,'https://api.openai.com/v1/responses');
    const body=JSON.parse(options.body);
    assert.equal(body.store,false);
    assert.equal(body.model,'gpt-5.4');
    const images=body.input[0].content.filter(c=>c.type==='input_image');
    assert.equal(gender,'女');
    assert.equal(images.length,4);
    assert.equal(images[3].image_url,'only-face');
    assert.ok(images.slice(0,3).every(c=>c.image_url.startsWith('data:image/png;base64,')));
    assert.doesNotMatch(options.body,/private-body|private-profile/);
    return reply(labels);
  });
  const model = (input,cfg,signal)=>analyze(input,cfg,signal,async(_,options)=>{
    reportCalls++;
    const {messages}=JSON.parse(options.body);
    assert.doesNotMatch(messages[0].content,/【面部量感】|【面部曲直感】|【造型动静建议】/);
    assert.equal(JSON.parse(messages[1].content[0].text).faceStyle.volume.value,3);
    const candidates=JSON.parse(messages[1].content[0].text).styleCandidates;
    assert.deepEqual(candidates.primary,[0,1,2,3,4,5,6,7,8]);
    const a=analysis();
    a.details.styleIndex=7;
    a.details.secondaryStyleIndex=6;
    a.details.styleScores=[35,30,67,22,25,55,81,93,44];
    a.details.volume=0;
    delete a.details.curvature;
    delete a.details.scaleEvidence.dynamics;
    const content = reportCalls===1 ? 'invalid' : JSON.stringify(a);
    return {ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content}}]})};
  });
  const jobs=createJobs(model,config,async()=>geometry(),async()=>({status:'unavailable',metrics:[]}),null,vision);
  const owner={};
  const job=jobs.create({profile:{gender:'女',age:28,height:165,weight:110,name:'private-profile'},images:{face:'only-face'}},owner,'gpt-offline-001');
  let state;
  for(let i=0;i<100;i++){
    state=jobs.read(job.id,owner);
    if(state.status!=='running') break;
    await new Promise(resolve=>setImmediate(resolve));
  }
  assert.equal(state.status,'completed',JSON.stringify(state.error));
  assert.equal(visionCalls,1);
  assert.equal(reportCalls,2);
  const report=state.report;
  assert.equal(report.versions.faceStylePlan,'D2');
  assert.equal(report.versions.faceStyleModel,'gpt-test');
  assert.equal(report.personalStyleAudit.index,7);
  assert.equal(report.personalStyleAudit.secondary.label,'自然风格');
  assert.match(report.provider,/OpenAI/);
  assert.deepEqual(report.judgmentAudit.dimensions.map(x=>x.result),[3,3,3]);
  assert.ok(report.judgmentAudit.dimensions.every(x=>x.provider==='OpenAI' && !x.facts.length));
  assert.deepEqual(view(report,[],[]).referenceStyles.map(c=>c.label),['中小量感','中偏曲','中偏静']);
});

test('D2 selects the correct charts in order and keeps each target separate',async()=>{
  const {createHash}=require('node:crypto');
  const expectedHashes={
    '女-曲直感':'376e4461b75283faa83cb7a046e6521773ad5f0e6819183097a2fe979d6e97f7',
    '女-造型动静':'a581cd9d3f86984bd261f2af5601d19659d81478f95eb9ad73d326dbcd58501c',
    '女-面部量感':'2a61d6be544d3a5c9d796656ccf2634af941667aea43759583aa6b3d01b7bcde',
    '男-曲直感':'3f7e938c85742d11b6fde7991e9c3797e9b7d388c08a587cf80837162c755d6e',
    '男-造型动静':'74b3819ee43e297b2ac7c224810e1bb86eadf5240b4de84a842a1c7f3ac165b1',
    '男-面部量感':'ad961c9f21a0657ea75105a62437363451bf954c570139c2d7ec917f3231ab36',
  };
  const signal=new AbortController().signal;
  for (const [gender,face] of [['男','a'],['女','b'],['男','c']]) {
    await analyzeFaceStyle(face,gender,config.openAIVision,signal,async(_,options)=>{
      const content=JSON.parse(options.body).input[0].content;
      const images=content.filter(x=>x.type==='input_image');
      assert.equal(images.length,4);
      for (const [i,name] of ['面部量感','曲直感','造型动静'].entries()) {
        const prefix='data:image/png;base64,';
        assert.ok(images[i].image_url.startsWith(prefix));
        const bytes=Buffer.from(images[i].image_url.slice(prefix.length),'base64');
        assert.equal(createHash('sha256').update(bytes).digest('hex'),expectedHashes[gender+'-'+name]);
      }
      assert.deepEqual(content.at(-1),{type:'input_image',image_url:face,detail:'high'});
      return reply(labels);
    });
  }
  await assert.rejects(analyzeFaceStyle('face','',config.openAIVision,signal,assert.fail),{code:'INVALID_PROFILE'});
});

test('GPT preserves abstentions, rejects unknown labels and fails explicitly on unavailable service',async()=>{
  const run=request=>analyzeFaceStyle('face','男',config.openAIVision,new AbortController().signal,request);
  const data=await run(async()=>reply({...labels,volume:{label:null,evidence:'有遮挡'}}));
  assert.equal(data.results.volume.value,null);
  await assert.rejects(run(async()=>reply({...labels,curvature:{label:'未知',evidence:'曲直'}})),{code:'VISION_OUTPUT'});
  await assert.rejects(run(async()=>({ok:false,status:401})),{code:'MODEL_AUTH'});
  await assert.rejects(run(async()=>({ok:false,status:429})),{code:'MODEL_BUSY'});
});
