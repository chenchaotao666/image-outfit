// Download a small, attributed local reference set from public WEAR pages.
// This does not obtain publication or commercial-use rights.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const {execFile} = require('node:child_process');
const {promisify} = require('node:util');
const exec = promisify(execFile);
const root = path.resolve(__dirname, '../images/wear');
const cache = path.join(os.tmpdir(), 'image-outfit-wear-samples');
fs.mkdirSync(root, {recursive:true});
fs.mkdirSync(cache, {recursive:true});
async function download(url, target) {
  await exec('curl.exe', ['-L','--fail','--connect-timeout','10','--max-time',url.endsWith('.jpg')?'25':'60','-sS',url,'-o',target], {windowsHide:true,maxBuffer:1024*1024});
}
function parsePage(html) {
  const match=html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if(!match) throw Error('Public page data unavailable');
  const fallback=JSON.parse(match[1]).props.pageProps.fallback;
  return Object.values(fallback).flatMap(v=>(v.content_tiles || []).map(t=>t.coordinate_tile?.coordinate).filter(Boolean));
}
function jpegSize(b) {
  if(b[0]!==255 || b[1]!==216) throw Error('Not a JPEG');
  let p=2;
  while(p+8<b.length) {
    if(b[p++]!==255) continue;
    const type=b[p++];
    if(type===216 || type===217) continue;
    const len=b.readUInt16BE(p);
    if([192,193,194].includes(type)) return {width:b.readUInt16BE(p+5),height:b.readUInt16BE(p+3)};
    if(len<2) break;
    p+=len;
  }
  throw Error('JPEG dimensions unavailable');
}
async function main() {
  const existing=path.join(root,'sources.json');
  const records=fs.existsSync(existing)?JSON.parse(fs.readFileSync(existing,'utf8')).images:[];
  const ids=new Set(records.map(r=>r.sourceId));
  const hashes=new Set(records.map(r=>r.sha256));
  const authors=new Map();
  for(const r of records) authors.set(r.author,(authors.get(r.author)||0)+1);
  const candidates=[];
  for(let page=1;page<=6 && candidates.length<280;page++) {
    const url='https://wear.jp/men-coordinate/'+(page>1?'?pageno='+page:'');
    const file=path.join(cache,`page-${page}.html`);
    if(!fs.existsSync(file)) {
      const first=path.join(os.tmpdir(),'outfit-wear-page.html');
      if(page===1 && fs.existsSync(first)) fs.copyFileSync(first,file);
      else await download(url,file);
    }
    for(const c of parsePage(fs.readFileSync(file,'utf8'))) {
      if(ids.has(c.id) || !c.image.url_1000)continue;
      const author=c.member.user_name;
      if((authors.get(author)||0)>=4)continue;
      ids.add(c.id);authors.set(author,(authors.get(author)||0)+1);
      candidates.push({sourceId:c.id,author,authorName:c.member.nick_name,sourceUrl:`https://wear.jp/${author}/${c.id}/`,imageUrl:c.image.url_1000,listingUrl:url,heightCm:c.height,publishedAt:c.published_at});
    }
    console.log(`Page ${page}: ${candidates.length} candidates`);
  }
  function save() {
    fs.writeFileSync(existing,JSON.stringify({source:'WEAR',purpose:'Local outfit inspiration prototype samples',rights:'Copyright belongs to the original rights holders. No publication or commercial-use license obtained.',downloadedAt:new Date().toISOString(),images:records},null,2));
  }
  while(records.length<200 && candidates.length) {
    const batch=candidates.splice(0,Math.min(8,200-records.length));
    const results=await Promise.allSettled(batch.map(async c=>{
      const filename=`wear-${c.sourceId}.jpg`, target=path.join(root,filename), temp=path.join(cache,filename);
      await download(c.imageUrl,temp);
      const b=fs.readFileSync(temp),size=jpegSize(b);
      if(size.width<500 || size.height<600)throw Error('Image too small');
      return {...c,filename,...size,bytes:b.length,sha256:crypto.createHash('sha256').update(b).digest('hex'),temp};
    }));
    for(const r of results) {
      if(r.status==='rejected'){console.log('Download failed:',r.reason.message.slice(0,180));continue;}
      const {temp,...record}=r.value;
      if(hashes.has(record.sha256))continue;
      const target=path.join(root,record.filename);
      if(fs.existsSync(target))throw Error('Refusing to overwrite '+target);
      fs.copyFileSync(temp,target);records.push(record);hashes.add(record.sha256);
    }
    save();console.log(`Downloaded ${records.length}/200`);
  }
  const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  fs.writeFileSync(path.join(root,'index.html'),`<!doctype html><meta charset="utf-8"><title>穿搭灵感测试图库</title><style>body{font-family:system-ui;background:#f4f1ea;margin:24px}main{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:16px}article{background:white;padding:8px}img{width:100%;aspect-ratio:3/4;object-fit:contain}small{display:block;color:#777}a{color:#54462f}</style><h1>${records.length} 张男装穿搭参考图</h1><p>本地测试素材，未取得上线展示或商业使用授权。点击作者查看原帖。</p><main>${records.map((r,i)=>`<article><img loading="lazy" src="${esc(r.filename)}"><a href="${esc(r.sourceUrl)}">${i+1}. ${esc(r.authorName)}</a><small>${r.width} × ${r.height} · ${esc(r.filename)}</small></article>`).join('')}</main>`);
  console.log(JSON.stringify({count:records.length,bytes:records.reduce((n,r)=>n+r.bytes,0),authors:new Set(records.map(r=>r.author)).size}));
  if(records.length!==200)process.exitCode=1;
}
main().catch(e=>{console.error(e);process.exitCode=1;});
