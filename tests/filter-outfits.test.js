const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {createHash} = require('node:crypto');
const {decision,transfer,version} = require('../scripts/filter-outfits.cjs');

test('只保留站立且上下身清楚的照片，无法判断的站姿待复核',()=>{
  const full = {pose:'standing',upper:'visible',lower:'visible'};
  assert.equal(decision(full),'keep');
  assert.equal(decision({...full,pose:'other'}),'remove');
  assert.equal(decision({...full,upper:'missing'}),'remove');
  assert.equal(decision({...full,lower:'missing',pose:'unknown'}),'remove');
  assert.equal(decision({...full,pose:'unknown'}),'review');
  assert.throws(()=>decision({pose:'other'}));
});

test('移出和恢复同步分析文件，跳过内容已变、待复核和其它页面',t=>{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'filter-outfits-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const rows = ['page-00001/a.jpg','page-00001/b.jpg','page-00001/c.jpg','page-00002/d.jpg'].map(name=>{
    const file = path.join(dir,name);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,name);
    return {imagePath:'images/no-logo/'+name,sha256:createHash('sha256').update(name).digest('hex'),
      action:'remove',pose:'other',upper:'visible',lower:'visible',version};
  });
  rows[1].action='review';
  fs.writeFileSync(path.join(dir,'page-00001/c.jpg'),'new');
  const index = path.join(dir,'outfits.json');
  fs.writeFileSync(index,JSON.stringify(rows));
  assert.equal(transfer(dir,rows,1,false),1);
  assert.deepEqual(JSON.parse(fs.readFileSync(index)),rows.slice(1));
  assert.equal(fs.existsSync(path.join(dir,'page-00001/a.jpg')),false);
  assert.equal(transfer(dir,rows,1,true),1);
  assert.equal(fs.readFileSync(path.join(dir,'page-00001/a.jpg'),'utf8'),'page-00001/a.jpg');
  assert.deepEqual(JSON.parse(fs.readFileSync(index)).find(r=>r.imagePath===rows[0].imagePath),rows[0]);
});
