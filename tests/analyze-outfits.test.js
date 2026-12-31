const test = require('node:test');
const assert = require('node:assert/strict');
const {DatabaseSync} = require('node:sqlite');
const {reference} = require('../scripts/analyze-outfits.cjs');
const {record} = require('../scripts/分析图片信息/analyze-outfits-chat.cjs');

test('对话分析校验照片、复用单品格式并保护已有记录', () => {
  const imagePath = 'fixture.jpg';
  const fs = require('node:fs');
  const dir = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'outfit-'));
  try {
    fs.writeFileSync(require('node:path').join(dir,imagePath), 'photo');
    const sha256 = require('node:crypto').createHash('sha256').update('photo').digest('hex');
    const files = [{imagePath, snap_id:'123'}], rows = new Map();
    const save = row => record([row], files, rows, dir);
    const row = {imagePath, sha256, items:[{...top, temperature:[10,20]},bottom]};
    assert.throws(() => save({...row, sha256:'changed'}), /变化/);
    assert.throws(() => save({...row, items:[{...top,category:'鞋'}]}), /分类/);
    save(row);
    const result = rows.get(imagePath);
    assert.equal(result.model,'codex-chat');
    assert.equal(result.snap_id,'123');
    assert.equal(result.pairable,true);
    assert.equal(result.items[0].temperature,'10°C ~ 20°C');
    assert.throws(() => save(row), /已分析/);
    result.model = 'deepseek-flash';
    assert.throws(() => save(row), /已分析/);
  } finally {
    fs.rmSync(dir, {recursive:true});
  }
});
const {library, recommendations} = require('../server/wardrobe/reference-library');

const top = {category:'上装', subcategory:'卫衣', label:'黑色卫衣', color:'黑色', seasons:['秋季']};
const bottom = {category:'下装', subcategory:'牛仔裤', label:'蓝色牛仔裤', color:'蓝色', seasons:['秋季']};

test('分析结果可通过图库校验并匹配衣橱上下装', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const refs = library(db);
  const row = reference([top, bottom]);
  assert.equal(row.pairable, true);
  const photo = 'data:image/jpeg;base64,/9j/2Q==';
  const {id} = refs.upload({...row, photo, thumb:photo});
  refs.update(id, {...row, version:1, published:1});
  const items = [{id:'a',family:'上装',subcategory:'卫衣',color:'黑色'},
    {id:'b',family:'下装',subcategory:'牛仔裤',color:'蓝色'}];
  const [card] = recommendations(refs.list(true), items);
  assert.deepEqual(card.photos, [id]);
  assert.equal(card.score, 6);
});

test('外套、连衣裙和无法识别的单品不补成上下装', () => {
  const coat = {...top, category:'外套', subcategory:'夹克'};
  const dress = {...top, category:'裙装', subcategory:'连衣裙'};
  assert.equal(reference([coat, bottom]).pairable, false);
  assert.equal(reference([dress]).pairable, false);
  assert.deepEqual(reference([top, {...bottom, subcategory:'', color:''}]).slots,
    [{family:'上装',subcategory:'卫衣',color:'黑色'}]);
});

test('PowerShell 转发时区分页码、数量和并发，多个丢失的参数名不能猜顺序', () => {
  const {parseOptions} = require('../scripts/analyze-outfits.cjs');
  const npm = {npm_lifecycle_event:'analyze:outfits'};
  for (const key of ['page','limit','jobs']) {
    assert.deepEqual(parseOptions(['2'], {...npm, ['npm_config_'+key]:'true'}), parseOptions(['--'+key,'2']));
  }
  assert.throws(() => parseOptions(['1','5'], {...npm,npm_config_page:'true',npm_config_limit:'true'}), /参数不明确/);
  assert.throws(() => parseOptions([], {...npm,npm_config_page:'true'}), /参数不明确/);
  assert.deepEqual(parseOptions(['--page','1','--limit','5']), {page:1,limit:5,jobs:3});
});
