const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {parseArgs} = require('node:util');
const {setTimeout: delay} = require('node:timers/promises');
const {config, loadEnv} = require('../server/config');
const {recognizeReference} = require('../server/wardrobe/recognize');
const {pairFamilies} = require('../miniprogram/shared/wardrobe-combinations');

const root = path.resolve(__dirname, '..');
const directory = path.join(root, 'images/no-logo');
const output = path.join(directory, 'outfits.json');
const analysisVersion = 2; // Includes wearable temperature in the reference prompt.

function* scanPages(directory, page, selectedFolders) {
  const folders = fs.readdirSync(directory, {withFileTypes:true}).sort((a,b) => a.name.localeCompare(b.name));
  for (const folder of folders) {
    if (!folder.isDirectory() || !/^page-\d+$/.test(folder.name)) continue;
    if (selectedFolders && !selectedFolders.has(folder.name)) continue;
    if (page && Number(folder.name.slice(5)) !== page) continue;
    const files = [];
    const dir = path.join(directory, folder.name);
    const manifest = path.join(dir, 'downloads.json');
    const sources = new Map((fs.existsSync(manifest) ? JSON.parse(fs.readFileSync(manifest,'utf8')).images : [])
      .map(row => [row.filename, row]));
    for (const file of fs.readdirSync(dir, {withFileTypes:true})) {
      if (!file.isFile() || !/\.(jpe?g|png)$/i.test(file.name)) continue;
      const imagePath = path.relative(root, path.join(dir, file.name)).split(path.sep).join('/');
      const {snap_id, media_id, source_url} = sources.get(file.name) || {};
      files.push({imagePath, snap_id, media_id, source_url});
    }
    yield* files.sort((a,b) => a.imagePath.localeCompare(b.imagePath));
  }
}

function scan(page) {
  return [...scanPages(directory, page)];
}

function reference(items) {
  const slots = items.filter(item => item.category && (item.subcategory || item.color))
    .map(({category:family, subcategory, color}) => ({family, subcategory, color}));
  const title = items.filter(i => i.category).map(i => i.label).join(' × ').slice(0,80);
  const tags = new Set(items.flatMap(i => [i.style, i.occasion, i.pattern, ...i.seasons, ...(i.tags || [])])
    .filter(Boolean).flatMap(s => s.split(' · ')));
  return {
    title:title || '待复核', slots, tags:[...tags].join(' ').slice(0,150), published:0,
    pairable:pairFamilies.every(family => slots.some(s => s.family === family)), items
  };
}

async function analyze(bytes, settings) {
  const mime = bytes[0] === 137 ? 'png' : 'jpeg';
  const image = 'data:image/' + mime + ';base64,' + bytes.toString('base64');
  for (let attempt=0; ; attempt++) {
    try {
      const {items} = await recognizeReference(image, settings);
      return reference(items);
    } catch (error) {
      if (attempt >= 2 || error.code !== 'MODEL_UNAVAILABLE') throw error;
      await delay(1500 * 2 ** attempt);
    }
  }
}

async function run(args, settings, target = output, files = scan(args.page)) {
  if (!files.length) throw Error('未找到对应页面的 JPEG 或 PNG 图片');
  const previous = fs.existsSync(target) ? JSON.parse(fs.readFileSync(target,'utf8')) : [];
  const rows = new Map(previous.map(row => [row.imagePath, row]));
  let count = 0, failed = 0, pairs = 0, consecutiveErrors = 0;
  const pending = files.values();
  async function worker() {
    while (count < args.limit && consecutiveErrors < 3) {
      const file = pending.next().value;
      if (!file) return;
      const bytes = fs.readFileSync(path.join(root, file.imagePath));
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      const prior = rows.get(file.imagePath);
      if (prior?.sha256 === sha256 && (prior.model === settings.model || prior.model === 'codex-chat') &&
          prior.analysisVersion === analysisVersion && !prior.error) continue;
      count++;
      const row = {...file, sha256, model:settings.model, analysisVersion};
      try {
        Object.assign(row, await analyze(bytes, settings));
        consecutiveErrors = 0;
        if (row.pairable) pairs++;
      } catch (error) {
        failed++;
        if (error.code === 'MODEL_UNAVAILABLE') consecutiveErrors++;
        Object.assign(row, prior?.sha256 === sha256 ? prior : reference([]), {error:error.code || error.message});
        process.exitCode = 1;
      }
      rows.set(file.imagePath, row);
      saveRows(target, rows);
      console.log(file.imagePath, row.error || row.title);
    }
  }
  await Promise.all(Array.from({length:args.jobs}, worker));
  console.log('本次处理 %d 张，可配对 %d 张，失败 %d 张，文件共 %d 条', count, pairs, failed, rows.size);
  if (consecutiveErrors >= 3) console.error('识别服务连续失败，已暂停，请检查接口后重新运行');
}

function parseOptions(args, env = {}) {
  const {values, positionals} = parseArgs({args, allowPositionals:true, options:{
    page:{type:'string'}, limit:{type:'string'}, jobs:{type:'string'}
  }});
  // PowerShell can consume -- before npm.ps1, leaving npm to parse the flags.
  const missing = [];
  if (env.npm_lifecycle_event === 'analyze:outfits') {
    for (const key of ['page','limit','jobs']) {
      const value = env['npm_config_' + key];
      if (values[key] !== undefined || value === undefined) continue;
      if (value === 'true') missing.push(key);
      else values[key] = value;
    }
  }
  if (missing.length > 1 || missing.length !== positionals.length) {
    throw Error('参数不明确，请直接运行 node scripts/analyze-outfits.cjs --page 1 --limit 10 等命令');
  }
  if (missing.length) values[missing[0]] = positionals[0];
  for (const [key,value] of Object.entries(values)) {
    if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(+value) || (key === 'jobs' && +value > 10))
      throw Error('--' + key + ' 需要正整数，并发上限为 10');
  }
  return {page:values.page ? Number(values.page) : undefined, limit:Number(values.limit || Infinity), jobs:Number(values.jobs || 3)};
}

async function main() {
  const args = parseOptions(process.argv.slice(2), process.env);
  if (process.env.OUTFIT_DRY_RUN === '1') {
    console.log('仅预览', args, '扫描图片数', scan(args.page).length);
    return;
  }
  loadEnv();
  const settings = config();
  if (!settings.apiKey) throw Error('请配置 DEEPSEEK_API_KEY');
  await run(args, settings);
}

if (require.main === module) main().catch(error => {console.error(error.message); process.exitCode = 1;});
function saveRows(target, rows) {
  const sorted = [...rows.values()].sort((a,b) => a.imagePath.localeCompare(b.imagePath));
  fs.writeFileSync(target + '.tmp', JSON.stringify(sorted, null, 2) + '\n');
  fs.renameSync(target + '.tmp', target);
}

module.exports = {reference, scan, scanPages, run, parseOptions, analysisVersion, saveRows, root, output};
