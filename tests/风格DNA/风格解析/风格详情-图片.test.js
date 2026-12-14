const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createApi } = require('../../../server/api');
const { preview } = require('../../../miniprogram/shared/sample-report');
const { view } = require('../../../miniprogram/packages/analysis/utils/report-v2');
const guide = require('../../../miniprogram/shared/guides/style-guide');
const catalog = require('../../../miniprogram/shared/guides/style-catalog');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname,'../../../miniprogram');

test('搭配合图不继承全局弹窗样式，六个可视区域都有单品', async ()=>{
  const sharp = require('sharp');
  const page = path.join(root,'packages/style-guide/pages/detail/index');
  const template = fs.readFileSync(page+'.wxml','utf8');
  const css = fs.readFileSync(page+'.wxss','utf8');
  const global = fs.readFileSync(path.join(root,'app.wxss'),'utf8');
  const tag = template.match(/<image\b[^>]*item\.image\.src[^>]*>/)[0];
  const className = tag.match(/class="([\w-]+)"/)[1];
  assert.doesNotMatch(global, new RegExp('\\.'+className+'(?![\\w-])'));
  const rule = css.split('.'+className+'{')[1].split('}')[0];
  assert.match(rule,/\bwidth:\s*200%/);
  assert.match(rule,/\bheight:\s*300%/);
  for (const kind of ['women','men']) {
    const report = preview(kind);
    for (const [index,label] of catalog.names(report).entries()) {
      report.personalStyleAudit = {index};
      const card = guide.view(report);
      const {data,info} = await sharp(path.join(root,card.looks[0].image.src)).greyscale().raw().toBuffer({resolveWithObject:true});
      const side = info.width/2;
      assert.equal(info.height,side*3);
      for (const {number,image} of card.looks) {
        const [,left,top] = image.imageStyle.match(/left:([-.\d]+)%;top:([-.\d]+)%/);
        const x0 = Math.round(-Number(left)*side/100);
        const y0 = Math.round(-Number(top)*side/100);
        let visible = 0;
        for(let y=y0;y<y0+side;y+=4)for(let x=Math.max(0,x0);x<x0+side;x+=4){
          if(data[y*info.width+x]<220)visible++;
        }
        assert.ok(visible > (side/4)**2*0.08,label+' 第 '+number+' 套显示区域为空');
      }
    }
  }
});

test('男女 15 种风格分别指向专属封面及六套穿搭，图片可从接口读取', async t=>{
  const api = createApi({});
  const server = http.createServer((req,res)=>api(req,res));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  const paths = new Set(), titles = new Set();
  for (const kind of ['women','men']) {
    const report = preview(kind);
    for (const [index,label] of catalog.names(report).entries()) {
      report.personalStyleAudit = { index,reason:'已保存的依据' };
      const card = guide.view(report);
      assert.equal(card.label,label);
      const thumbnail = view(report).styleStory.cover;
      for (const file of [thumbnail,card.cover.src,card.looks[0].image.src]) {
        assert.match(file,/^\/packages\/(analysis|style-guide)\/.+\.webp$/);
        const bytes=require('node:fs').readFileSync(require('node:path').join(__dirname,'../../../miniprogram',file));
        assert.equal(bytes.toString('ascii',8,12),'WEBP');
      }
      assert.equal(card.principles.length,4);
      assert.equal(card.looks.length,6);
      assert.equal(new Set(card.looks.map(look=>look.image.imageStyle)).size,6);
      for(const look of card.looks) {
        titles.add(look.title);
        assert.equal(look.image.src,card.looks[0].image.src);
      }
      for(const src of [card.cover.original,card.looks[0].image.original]){
        const path = new URL(src,base).pathname;
        paths.add(path);
        const response = await fetch(base+path+'?v=0');
        assert.equal(response.status,200);
        assert.equal(response.headers.get('content-type'),'image/png');
        const png = Buffer.from(await response.arrayBuffer());
        assert.equal(png.readUInt32BE(0),0x89504e47);
      }
    }
  }
  assert.equal(paths.size,30);
  assert.equal(titles.size,90);
  assert.notEqual((await fetch(base+'/api/style-guide/w9-cover.png')).status,200);
});
