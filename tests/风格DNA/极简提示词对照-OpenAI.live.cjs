// node tests/风格DNA/极简提示词对照-OpenAI.live.cjs --run results.jsonl
// 真实付费请求。新文件执行 80 次，原文件只补齐缺失的调用。
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { EnvHttpProxyAgent, fetch } = require('undici');
const { portraits } = require('../头像/样本.cjs');
const { loadEnv, config } = require('../../server/config');
const { guides } = require('../../miniprogram/packages/analysis/utils/style-interpretation');
const names = { volume:'面部量感', curvature:'面部曲直感', dynamics:'造型动静' };
const keys = Object.keys(names);
const levels = k => guides[k].levels.map(l => l.label);
const intro = '你是一名专业的个人形象顾问，请根据这张正脸照片，从整体视觉感受独立判断以下属性。每项用一句中文简述理由并选择一个档位，无法判断时填 null。';

function makeBody(model, photo, fields) {
  const text = [intro, ...fields.map(k => k+' '+names[k]+'：'+levels(k).join('、'))].join('\n');
  const properties = Object.fromEntries(fields.map(k => [k, {
    type:'object', additionalProperties:false, required:['evidence','label'],
    properties:{evidence:{type:'string'}, label:{type:['string','null'],enum:[...levels(k),null]}}
  }]));
  return {model, store:false, input:[{role:'user', content:[
    {type:'input_text', text}, {type:'input_image', image_url:photo, detail:'high'}
  ]}], text:{format:{type:'json_schema', name:'style_dna', strict:true,
    schema:{type:'object', properties, required:fields, additionalProperties:false}}}};
}

async function main() {
  const [flag,file] = process.argv.slice(2);
  assert(flag==='--run' && file?.endsWith('.jsonl'), '需指定 --run 文件名.jsonl');
  loadEnv();
  const {apiKey, model, timeout} = config().openAIVision;
  assert(apiKey, '缺少 OPENAI_API_KEY');
  const done = new Set();
  if (fs.existsSync(file)) for (const line of fs.readFileSync(file,'utf8').split(/\r?\n/).filter(Boolean)) {
    const row = JSON.parse(line);
    assert.equal(row.requestedModel,model);
    done.add(row.key);
  }
  const queue = [];
  for (const round of [1,2]) for (const p of portraits) {
    const groups = [keys,...keys.map(k=>[k])];
    for (const fields of round===1 ? groups : groups.reverse()) {
      const key = [round,p.id,...fields].join('/');
      if (!done.has(key)) queue.push({key,round,p,fields});
    }
  }
  const dispatcher = new EnvHttpProxyAgent();
  async function worker() {
    while (queue.length) {
      const {key,round,p,fields} = queue.shift();
      const res = await fetch('https://api.openai.com/v1/responses',{
        method:'POST', redirect:'error', dispatcher, signal:AbortSignal.timeout(timeout || 90000),
        headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json'},
        body:JSON.stringify(makeBody(model,p.photo(),fields))
      });
      assert(res.ok,'HTTP '+res.status);
      const data = await res.json();
      assert.equal(data.status,'completed');
      const results = JSON.parse(data.output.flatMap(o=>o.content||[]).find(c=>c.type==='output_text').text);
      for (const k of fields) {
        assert(results[k].evidence.trim());
        assert(results[k].label===null || levels(k).includes(results[k].label));
      }
      const row = {key,round,id:p.id,plan:fields.length===1?'C':'B',requestedModel:model,
        model:data.model,input:data.usage.input_tokens,output:data.usage.output_tokens,results};
      fs.appendFileSync(file,JSON.stringify(row)+'\n');
      console.log(++count,key);
    }
  }
  let count = done.size;
  try { await Promise.all(Array.from({length:5},worker)); }
  finally { queue.length=0; await dispatcher.close(); }
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
