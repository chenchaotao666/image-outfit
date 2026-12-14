// node tests/风格DNA/视觉参照-OpenAI.live.cjs --run tests/头像/GPT-D.jsonl
// node tests/风格DNA/视觉参照-OpenAI.live.cjs --d2 tests/头像/GPT-D2.jsonl
// node tests/风格DNA/视觉参照-OpenAI.live.cjs --d3 tests/头像/GPT-D3.jsonl
// node tests/风格DNA/视觉参照-OpenAI.live.cjs --d4 tests/头像/GPT-D4.jsonl
// node tests/风格DNA/视觉参照-OpenAI.live.cjs --d5 tests/头像/GPT-D5.jsonl
// 新文件两轮共 20 次付费调用，已有记录按请求哈希回放。
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { fetch } = require('undici');
const { createHash } = require('node:crypto');
const { portraits } = require('../头像/样本.cjs');
const { loadEnv, config } = require('../../server/config');
const { analyzeFaceStyle } = require('../../server/providers/openai-face-style');
const { guides } = require('../../miniprogram/packages/analysis/utils/style-interpretation');

const labels = {
  'female-face':   '中量感、中偏曲、中偏静',
  'female-face-2': '中小量感、直曲居中、静态',
  'female-face-3': '中量感、中偏直、中偏动',
  'female-face-4': '中大量感、中偏曲、中偏动',
  'female-face-5': '中小量感、中偏曲、静态',
  'male-face':     '中量感、中偏直、动静居中',
  'male-face-2':   '中量感、中偏直、中偏静',
  'male-face-3':   '中大量感、直曲居中、中偏动',
  'male-face-4':   '中小量感、中偏曲、静态',
  'male-face-5':   '中大量感、中偏直、动态'
};
const instruction = '前九张为参照，每张图前的标签依次是量感、曲直感、动静。分别比较三个维度，只判断最后的待测图。参照未覆盖的档位也可选择。';
const text = value => ({type:'input_text',text:value});
const scales = [
  ['面部量感','大量感、中大量感、中量感、中小量感、小量感'],
  ['曲直感','直线感、中偏直、直曲居中、中偏曲、曲线感'],
  ['造型动静','动态、中偏动、动静居中、中偏静、静态']
];
function fixedReferences(gender,plan) {
  return scales.map(([name,levels])=>{
    const version = name==='造型动静' && plan==='D3' ? 'D3' : 'D2';
    const file = version+'参照图/'+gender+'-'+name+'.png';
    const bytes = fs.readFileSync(path.join(__dirname,'../头像',file));
    return {file,caption:text(name+'参照图，从左到右依次为'+levels),
      image:{type:'input_image',image_url:'data:image/png;base64,'+bytes.toString('base64'),detail:'high'}};
  });
}

const dimensions = ['volume','curvature','dynamics'];
function numberRequest(body,sheets,target) {
  body.input[0].content = [
    text('你是形象造型顾问。前三张是参照图，每张从左到右编号 1 到 5。对最后一张待测正脸，每项独立选择与对应参照图最接近的列号。只比较该项特征，忽略拍摄距离、发型、表情、服饰与光线。只返回三个整数。'),
    text('volume 面部量感，比较眼鼻唇相对脸幅的占比及留白。'),sheets[0].image,
    text('curvature 曲直感，比较颧颌、眉眼、鼻唇的线条弧度。'),sheets[1].image,
    text('dynamics 造型动静，比较眉眼、鼻唇和颧颌之间的视觉张力与变化节奏。'),sheets[2].image,
    text('待测图'),target
  ];
  body.text.format.schema.properties = Object.fromEntries(dimensions.map(k=>[k,
    {type:'integer',enum:[1,2,3,4,5]}]));
}

// Keep the raw column numbers. Adapt to the existing provider parser only in this test.
function mapColumns(columns) {
  return Object.fromEntries(dimensions.map((k,i)=>{
    const n=columns[k];
    assert(Number.isInteger(n) && n>=1 && n<=5);
    const label=scales[i][1].split('、')[n-1];
    assert.equal(guides[k].levels[n-1].label,label);
    return [k,{label,evidence:'参照图第'+n+'列'}];
  }));
}

async function main() {
  const [flag,file] = process.argv.slice(2);
  const plan = new Map([['--run','D'],['--d2','D2'],['--d3','D3'],['--d4','D4'],['--d5','D5']]).get(flag);
  assert(plan && file?.endsWith('.jsonl'), '需指定 --run 或 --d2 至 --d5 和文件名.jsonl');
  const charts = ['D','D2'].includes(plan) ? null : {男:fixedReferences('男',plan),女:fixedReferences('女',plan)};
  loadEnv();
  const settings = config().openAIVision;
  const photos = new Map(portraits.map(p=>[p.id,p.photo()]));
  assert.equal(new Set(photos.values()).size,10);
  assert.deepEqual([...photos.keys()].sort(),Object.keys(labels).sort());
  const saved = new Map();
  if (fs.existsSync(file)) for (const line of fs.readFileSync(file,'utf8').split(/\r?\n/).filter(Boolean)) {
    const row = JSON.parse(line);
    assert.equal(row.plan,plan);
    saved.set(row.key,row);
  }
  for (const round of [1,2]) {
    const queue = [...photos.keys()];
    async function worker() {
      while (queue.length) {
        const id = queue.shift();
        const key = round+'/'+id;
        const gender = portraits.find(p=>p.id===id).gender;
        const sheets = charts?.[gender];
        const refs = plan==='D2' ? scales.map(([name])=>gender+'-'+name+'.png') : sheets ? sheets.map(s=>s.file) : [...photos.keys()].filter(k=>k!==id);
        const result = await analyzeFaceStyle(photos.get(id),gender,settings,new AbortController().signal,async (url,opts)=>{
          // Replay D2 against the unmodified production request.
          let payload = opts.body;
          if (plan!=='D2') {
            const body = JSON.parse(payload);
            const content = body.input[0].content;
            const target = content.at(-1);
            if (plan==='D') {
              const examples = refs.flatMap(k=>[
                text('参照图 '+labels[k]),{type:'input_image',image_url:photos.get(k),detail:'low'}
              ]);
              body.input[0].content = [content[0],text(instruction),...examples,text('待测图'),target];
            } else if (plan==='D5') {
              numberRequest(body,sheets,target);
            } else {
              if (plan==='D4') body.temperature=0;
              body.input[0].content = [content[0],content[1],...sheets.flatMap(s=>[s.caption,s.image]),text('待测图'),target];
            }
            payload = JSON.stringify(body);
          }
          const hash = createHash('sha256').update(payload).digest('hex');
          if (saved.has(key)) {
            assert.equal(saved.get(key).hash,hash,'输入已变更，请使用新文件');
            const {model,results,inputTokens,outputTokens} = saved.get(key);
            if (plan==='D5') {
              const mapped=mapColumns(saved.get(key).columns);
              for(const k of dimensions) assert.equal(mapped[k].label,results[k].label);
            }
            return {ok:true,json:async()=>({status:'completed',model,
              usage:{input_tokens:inputTokens,output_tokens:outputTokens},
              output:[{content:[{type:'output_text',text:JSON.stringify(results)}]}]})};
          }
          saved.set(key,{key,plan,round,id,refs,hash});
          const res=await fetch(url,{...opts,body:payload});
          if (plan!=='D5' || !res.ok) return res;
          const data=await res.json();
          const output=data.output?.flatMap(o=>o.content||[]).find(c=>c.type==='output_text');
          if (data.status==='completed' && output) {
            const columns=JSON.parse(output.text);
            saved.get(key).columns=columns;
            output.text=JSON.stringify(mapColumns(columns));
          }
          return {ok:true,json:async()=>data};
        });
        const row = saved.get(key);
        if (!row.results) fs.appendFileSync(file,JSON.stringify({...result,...row})+'\n');
        console.log(key,Object.values(result.results).map(x=>x.label).join(' '));
      }
    }
    await Promise.all(Array.from({length:3},worker));
  }
}
main().catch(err=>{console.error(err.message);process.exitCode=1;});
