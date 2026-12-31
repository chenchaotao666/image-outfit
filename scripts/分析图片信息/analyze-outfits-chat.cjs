const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {scanPages, reference, parseOptions, analysisVersion, saveRows, root} = require('../analyze-outfits.cjs');
const {normalizeReference, referenceCatalog} = require('../../server/wardrobe/recognize');
const directory = path.join(root, 'images/musinsa');
const output = path.join(root, 'images/musinsa-data/outfits.json');

function current(row, sha256) {
  return row?.sha256 === sha256 && row.analysisVersion === analysisVersion && !row.error;
}

function digest(imagePath, base) {
  return createHash('sha256').update(fs.readFileSync(path.join(base, imagePath))).digest('hex');
}

function record(batch, files, rows, base = root) {
  if (!Array.isArray(batch) || !batch.length) throw Error('需要非空的图片分析数组');
  const index = new Map(files.map(file => [file.imagePath, file]));
  for (const {imagePath, sha256, items} of batch) {
    const file = index.get(imagePath);
    if (!file || digest(imagePath, base) !== sha256) throw Error('图片不存在或已变化 ' + imagePath);
    if (current(rows.get(imagePath), sha256)) throw Error('已分析 ' + imagePath);
    const normalized = normalizeReference(items);
    if (normalized.some((item,i) => !item.category || (items[i].subcategory && !item.subcategory) ||
        (items[i].color && !item.color))) throw Error('请核对分类和颜色 ' + imagePath);
    rows.set(imagePath, {...file, sha256, model:'codex-chat', analysisVersion, ...reference(normalized)});
  }
}

function main([command, ...args]) {
  if (command === 'options') {
    const {choices} = require('../../miniprogram/packages/wardrobe/utils/garment-catalog');
    return console.log(JSON.stringify({categories:referenceCatalog(), choices}));
  }
  const previous = fs.existsSync(output) ? JSON.parse(fs.readFileSync(output,'utf8')) : [];
  const rows = new Map(previous.map(row => [row.imagePath, row]));
  if (command === 'record' && args.length === 1) {
    const batch = JSON.parse(fs.readFileSync(args[0], 'utf8').replace(/^\uFEFF/, ''));
    const folders = new Set(batch.map(row => row.imagePath.split('/')[2]));
    record(batch, [...scanPages(directory, undefined, folders)], rows);
    fs.mkdirSync(path.dirname(output), {recursive:true});
    saveRows(output, rows);
    return console.log('已保存 %d 张，共 %d 条', batch.length, rows.size);
  }
  if (command !== 'next') throw Error('用法 next [--page 1] [--limit 5] 或 record 文件.json');
  const {page, limit} = parseOptions(args);
  const batch = [];
  for (const {imagePath} of scanPages(directory, page)) {
    const sha256 = digest(imagePath, root);
    if (current(rows.get(imagePath), sha256)) continue;
    batch.push({imagePath, sha256});
    if (batch.length >= (Number.isFinite(limit) ? limit : 5)) break;
  }
  console.log(JSON.stringify(batch, null, 2));
}

if (require.main === module) {
  try { main(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = {record};
