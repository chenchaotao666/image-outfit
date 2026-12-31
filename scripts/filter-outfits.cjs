const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {parseArgs} = require('node:util');
const {config, loadEnv} = require('../server/config');
const {image} = require('../server/contract');
const {scan, parseOptions} = require('./analyze-outfits.cjs');

const root = path.resolve(__dirname, '..');
const prompt = [
  '筛选站立穿搭照。只看同一个主要人物，不拼接多人。多人无明确主体、严重遮挡或不能确定时填 unknown。',
  'pose 取 standing（直立站姿，含自然迈步、倚靠但双腿支撑）、other（坐、蹲、跪、躺、跳跃、无人或平铺）、unknown。',
  'upper 和 lower 分别判断上身和下身衣着，值为 visible、missing、unknown。明确被裁掉或遮住填 missing。',
  '上身需看清肩部至腰部主要衣着，下身需看清腰胯附近到至少膝部的穿着和轮廓。只露腰带、裤头或一小截裤腿不算。只裁掉头或脚可以。连衣裙、连体裤、长外套按实际覆盖上下身的可见范围判断。',
  '只输出 JSON 对象，字段 pose、upper、lower、reason，reason 简短中文说明实际可见范围和姿势。'
].join('\n');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const version = hash(prompt);
const read = file => fs.existsSync(file) ? JSON.parse(fs.readFileSync(file,'utf8')) : [];
function save(file, data) {
  fs.writeFileSync(file+'.tmp', JSON.stringify(data,null,2)+'\n');
  fs.renameSync(file+'.tmp', file);
}

function decision({pose,upper,lower}) {
  if (!['standing','other','unknown'].includes(pose) ||
      ![upper,lower].every(v => ['visible','missing','unknown'].includes(v))) throw Error('无效识别结果');
  if (pose === 'other' || [upper,lower].includes('missing')) return 'remove';
  return [pose,upper,lower].includes('unknown') ? 'review' : 'keep';
}

async function classify(bytes, settings) {

  const url = image('data:image/'+(bytes[0]===137?'png':'jpeg')+';base64,'+bytes.toString('base64'));
  const response = await fetch(settings.baseUrl+'/chat/completions',{
    method:'POST', redirect:'error', signal:AbortSignal.timeout(settings.timeout),
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+settings.apiKey},
    body:JSON.stringify({
      model:settings.model, temperature:0, thinking:{type:'disabled'}, max_tokens:350,
      response_format:{type:'json_object'},
      messages:[{role:'system',content:prompt},{role:'user',content:[
        {type:'text',text:'请判断这张穿搭图片并返回 JSON。'},
        {type:'image_url',image_url:{url}}
      ]}]
    })
  });
  if (!response.ok) throw Error('HTTP '+response.status);
  const choice = (await response.json()).choices?.[0];
  if (choice?.finish_reason !== 'stop') throw Error('识别未完成');
  const {pose,upper,lower,reason} = JSON.parse(choice.message.content);
  return {pose,upper,lower,reason,action:decision({pose,upper,lower})};
}

async function preview(files, report, options, settings) {
  const rows = new Map(read(report).map(r=>[r.imagePath,r]));
  const pending = files.values();
  const stats = {keep:0,remove:0,review:0,error:0};
  let requests = 0, failures = 0;
  async function worker() {
    while (requests < options.limit && failures < 3) {
      const file = pending.next().value;
      if (!file) return;
      const {imagePath} = file;
      const bytes = fs.readFileSync(path.join(root,imagePath));
      const sha256 = hash(bytes);
      const cached = rows.get(imagePath);
      if (cached?.sha256 === sha256 && cached.version === version &&
          cached.model === settings.model && !cached.error) {
        stats[cached.action]++;
        continue;
      }
      requests++;
      const row = {imagePath,sha256,version,model:settings.model};
      try {
        Object.assign(row,await classify(bytes,settings));
        failures = 0;
      } catch (error) {
        row.error = error.message;
        row.action = 'error';
        failures++;
        process.exitCode = 1;
      }
      stats[row.action]++;
      rows.set(imagePath,row);
      save(report,[...rows.values()]);
      console.log(row.action,imagePath,row.reason || row.error);
    }
  }
  await Promise.all(Array.from({length:options.jobs},worker));
  console.log('仅预览，新增请求',requests,stats,report);
  if (failures >= 3) console.error('连续识别失败，已暂停。重跑可续传。');
}

// Only move files matching reviewed image hashes. Never overwrite an existing photo.
function transfer(base, rows, page, restore) {
  const archive = path.join(base,'.filtered');
  const index = path.join(base,'outfits.json');
  const backup = path.join(archive,'outfits.json');
  const active = new Map(read(index).map(r=>[r.imagePath,r]));
  const saved = new Map(read(backup).map(r=>[r.imagePath,r]));
  let moved = 0;
  for (const row of rows) {
    const {imagePath,sha256} = row;
    const match = /^images\/no-logo\/(page-(\d+))\/([^\\/:]+\.(?:jpe?g|png))$/i.exec(imagePath);
    if (!match || (page && +match[2] !== page) || row.error || row.action !== 'remove') continue;
    if (!restore && (row.version !== version || decision(row) !== 'remove')) continue;
    const original = path.join(base,match[1],match[3]);
    const stored = path.join(archive,match[1],match[3]);
    const [src,dest] = restore ? [stored,original] : [original,stored];
    if (!fs.existsSync(src)) continue;
    if (fs.existsSync(dest) || hash(fs.readFileSync(src)) !== sha256) {
      console.warn('文件已改变或目标存在，跳过',imagePath);
      continue;
    }
    fs.mkdirSync(path.dirname(dest),{recursive:true});
    const [from,to] = restore ? [saved,active] : [active,saved];
    if (from.has(imagePath)) {
      if (to.has(imagePath)) throw Error('已有同名分析记录 '+imagePath);
      to.set(imagePath,from.get(imagePath));
      save(restore ? index : backup,[...to.values()]);
    }
    fs.renameSync(src,dest);
    if (from.delete(imagePath)) save(restore ? backup : index,[...from.values()]);
    moved++;
  }
  return moved;
}

async function main() {
  const {values} = parseArgs({options:{record:{type:'string'},provider:{type:'string',default:'chat'},page:{type:'string'},limit:{type:'string'},jobs:{type:'string'},
    apply:{type:'boolean'},restore:{type:'boolean'}}});
  const {apply,restore,provider,record,...numeric} = values;
  if (!['chat','deepseek'].includes(provider)) throw Error('--provider 只支持 chat 或 deepseek');
  const options = parseOptions(Object.entries(numeric).flatMap(([k,v])=>['--'+k,v]));
  const base = path.join(root,'images/no-logo');
  const report = path.join(base,provider==='chat'?'pose-filter-chat.json':'pose-filter.json');
  if (record !== undefined && (apply || restore || provider !== 'chat')) throw Error('请单独记录聊天判断');
  if (apply || restore) {
    if ((apply && restore) || numeric.limit || numeric.jobs) throw Error('应用或恢复时仅可附加 --page');
    if (!fs.existsSync(report)) throw Error('请先运行预览生成报告');
    console.log(restore?'已恢复':'已移出',transfer(base,read(report),options.page,restore),'张');
    return;
  }
  if (provider === 'chat') {
    const batch = path.join(base,'pose-batch.json');
    const rows = new Map(read(report).map(row=>[row.imagePath,row]));
    if (record !== undefined) {
      const pending = read(batch);
      if (!pending.length || record.length !== pending.length || !/^[KSUL?]+$/.test(record))
        throw Error('请按批次顺序每图提供一个判断 K/S/U/L/?');
      pending.forEach(({imagePath,sha256},i)=>{
        const code = record[i];
        const pose = code==='K'?'standing':code==='S'?'other':'unknown';
        const upper = code==='U'?'missing':code==='K'?'visible':'unknown';
        const lower = code==='L'?'missing':code==='K'?'visible':'unknown';
        const reason = {K:'站立且衣着完整',S:'非站立或无主体',U:'上身不全',L:'下身不全','?':'待复核'}[code];
        rows.set(imagePath,{imagePath,sha256,version,model:'chat',pose,upper,lower,reason,
          action:decision({pose,upper,lower})});
      });
      save(report,[...rows.values()]);
      save(batch,[]);
      console.log('已记录',pending.length,'张，未移动图片');
      return;
    }
    const pending = [];
    for (const {imagePath} of scan(options.page)) {
      const sha256 = hash(fs.readFileSync(path.join(root,imagePath)));
      if (rows.get(imagePath)?.sha256===sha256 && rows.get(imagePath).version===version) continue;
      pending.push({imagePath,sha256});
      if (pending.length >= Math.min(options.limit,24)) break;
    }
    save(batch,pending);
    pending.forEach((row,i)=>console.log(i+1,row.imagePath));
    console.log('本批待聊天看图',pending.length,'张。K 保留，S 非站姿，U 缺上身，L 缺下身，? 待复核');
    return;
  }
  loadEnv();
  const settings = config();
  if (!settings.apiKey) throw Error('请配置 DEEPSEEK_API_KEY');
  await preview(scan(options.page),report,options,settings);
}
if (require.main === module) main().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports = {decision,transfer,version};
