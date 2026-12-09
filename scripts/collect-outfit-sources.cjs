const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {execFile}=require('node:child_process'),{promisify}=require('node:util');
const exec=promisify(execFile),root=path.resolve(__dirname,'../images'),cache=path.join(os.tmpdir(),'image-outfit-sources');
const names=['wear','musinsa','codibook','vogue','mrporter','zalando'];
const source=process.argv[2]||'vogue';if(!names.includes(source))throw Error('Unknown source');
const folder=path.join(root,source);fs.mkdirSync(folder,{recursive:true});fs.mkdirSync(cache,{recursive:true});
async function download(url,file,seconds=30){await exec('curl.exe',['-L','--fail','--connect-timeout','12','--max-time',String(seconds),'-sS',url,'-o',file],{windowsHide:true,maxBuffer:1024*1024});}
function size(b){
 if(b[0]===137&&b.toString('ascii',1,4)==='PNG')return{width:b.readUInt32BE(16),height:b.readUInt32BE(20),extension:'png'};
 if(b[0]!==255||b[1]!==216)throw Error('Unsupported or invalid image');
 for(let p=2;p+8<b.length;){if(b[p++]!==255)continue;const t=b[p++];if(t===216||t===217)continue;const n=b.readUInt16BE(p);if([192,193,194].includes(t))return{width:b.readUInt16BE(p+5),height:b.readUInt16BE(p+3),extension:'jpg'};if(n<2)break;p+=n;}
 throw Error('Invalid JPEG');
}
function decode(s){return String(s||'').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#x27;|&#39;/g,"'");}
async function discoverVogue(){
 const listing=fs.readFileSync(path.join(cache,'vogue.html'),'utf8');
 const pages=[...new Set([...listing.matchAll(/href="(\/slideshow\/[^"#]+)"/g)].map(m=>m[1]))].filter(v=>/street-style/.test(v)&&/paris|milan|london|new-york|copenhagen|berlin/.test(v)).slice(0,6);
 const all=new Map();
 for(const [i,p]of pages.entries()){
  const url='https://www.vogue.com'+p,file=path.join(cache,'vogue-gallery-'+i+'.html');
  try{
   if(p==='/slideshow/the-best-street-style-photos-from-the-spring-2027-shows-in-paris'&&fs.existsSync(path.join(cache,'vogue_gallery.html')))fs.copyFileSync(path.join(cache,'vogue_gallery.html'),file);
   if(!fs.existsSync(file))await download(url,file,60);
   const html=fs.readFileSync(file,'utf8');
   const title=decode(html.match(/<title[^>]*>(.*?)<\/title>/s)?.[1]);
   for(const m of html.matchAll(/<img[^>]+>/g)){
    const tag=m[0],imageUrl=decode(tag.match(/\ssrc="([^"]+)"/)?.[1]),alt=decode(tag.match(/\salt="([^"]*)"/)?.[1]);
    const id=imageUrl.match(/assets\.vogue\.com\/photos\/([^/]+)\/master\//)?.[1];
    if(!id||all.has(id)||!/Clothing|Fashion|Coat|Jacket|Dress|Pants|Skirt/i.test(alt))continue;
    all.set(id,{sourceId:id,sourceUrl:url,imageUrl,caption:alt,collection:title,type:'street-style',score:/Footwear|Shoe|Heel|Boot/i.test(alt)?2:/Pants|Skirt|Dress/i.test(alt)?1:0});
   }
   console.log(`Vogue gallery ${i+1}: ${all.size} candidates`);
  }catch(e){console.log('Gallery failed',url,(e.stderr||e.message).slice(0,100));}
 }
 return [...all.values()].sort((a,b)=>b.score-a.score);
}
function gallery(records){const e=s=>String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));fs.writeFileSync(path.join(folder,'index.html'),`<!doctype html><meta charset="utf-8"><title>${source} 穿搭参考</title><style>body{font-family:system-ui;background:#f4f1ea;margin:24px}main{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:16px}article{background:white;padding:8px}img{width:100%;height:280px;object-fit:contain}small{display:block;color:#777}a{color:#54462f}</style><a href="../index.html">所有来源</a><h1>${source} · ${records.length} 张</h1><p>本地测试参考，未取得公开展示或商业使用授权。</p><main>${records.map((r,i)=>`<article><img loading="lazy" src="${e(r.filename)}"><a href="${e(r.sourceUrl)}">${i+1}. 原始页面</a><small>${e(r.collection||r.authorName||r.caption)}<br>${r.width} × ${r.height}</small></article>`).join('')}</main>`);}
async function main(){
 const manifest=path.join(folder,'sources.json');const records=fs.existsSync(manifest)?JSON.parse(fs.readFileSync(manifest)).images:[];
 const candidateFile=path.join(folder,'candidates.json');
 let candidates=fs.existsSync(candidateFile)?JSON.parse(fs.readFileSync(candidateFile)):source==='vogue'?await discoverVogue():[];
 fs.writeFileSync(candidateFile,JSON.stringify(candidates,null,2));
 const ids=new Set(records.map(r=>r.sourceId)),hashes=new Set(records.map(r=>r.sha256));candidates=candidates.filter(r=>!ids.has(r.sourceId));
 const failures=[];
 function save(){fs.writeFileSync(manifest,JSON.stringify({source,requested:200,downloadedAt:new Date().toISOString(),rights:'No publication or commercial-use rights obtained. Original rights holders retain copyright.',images:records,failures},null,2));gallery(records);}
 while(records.length<200&&candidates.length){
  const batch=candidates.splice(0,Math.min(6,200-records.length));
  const results=await Promise.allSettled(batch.map(async c=>{
   const temp=path.join(cache,source+'-'+c.sourceId+'.download');await download(c.imageUrl,temp,30);
   const b=fs.readFileSync(temp),d=size(b);if(d.width<450||d.height<450)throw Error('Image below minimum size');
   return{...c,...d,bytes:b.length,sha256:crypto.createHash('sha256').update(b).digest('hex'),temp};
  }));
  for(let i=0;i<results.length;i++){
   const r=results[i];if(r.status==='rejected'){failures.push({sourceId:batch[i].sourceId,error:(r.reason.stderr||r.reason.message).slice(0,200)});continue;}
   const {temp,extension,score,...record}=r.value;if(hashes.has(record.sha256))continue;
   record.filename=`${source}-${record.sourceId}.${extension}`;
   const target=path.join(folder,record.filename);if(fs.existsSync(target))throw Error('Would overwrite '+target);
   fs.copyFileSync(temp,target);records.push(record);hashes.add(record.sha256);
  }
  save();console.log(`${source}: ${records.length}/200, ${failures.length} skipped`);
 }
 save();console.log(JSON.stringify({source,count:records.length,bytes:records.reduce((n,r)=>n+r.bytes,0)}));
 if(records.length<200)process.exitCode=1;
}
main().catch(e=>{console.error(e);process.exitCode=1});
