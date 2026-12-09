const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {execFile}=require('node:child_process');
const exec=require('node:util').promisify(execFile);
const root=path.resolve(__dirname,'../images/musinsa'),manifestPath=path.join(root,'sources.json');
const manifest=JSON.parse(fs.readFileSync(manifestPath,'utf8'));
function dimensions(b){if(b[0]!==255||b[1]!==216)throw Error('Not JPEG');for(let p=2;p+8<b.length;){if(b[p++]!==255)continue;const t=b[p++];if(t===216||t===217)continue;const n=b.readUInt16BE(p);if([192,193,194].includes(t))return{width:b.readUInt16BE(p+5),height:b.readUInt16BE(p+3)};if(n<2)break;p+=n;}throw Error('Invalid JPEG');}
(async()=>{
 for(let offset=0;offset<manifest.images.length;offset+=4){
  const results=await Promise.allSettled(manifest.images.slice(offset,offset+4).map(async r=>{
   if(r.width>260)return;
   const url=new URL(r.imageUrl);if(url.hostname!=='image.msscdn.net')throw Error('Unexpected image host');
   const temp=path.join(os.tmpdir(),`musinsa-hq-${r.sourceId}.jpg`);
   await exec('curl.exe',['-L','--fail','--connect-timeout','10','--max-time','30','-sS',url.href,'-o',temp],{windowsHide:true});
   const b=fs.readFileSync(temp),d=dimensions(b);if(d.width<=r.width)throw Error('No quality improvement');
   fs.writeFileSync(path.join(root,r.filename),b);
   Object.assign(r,d,{bytes:b.length,sha256:crypto.createHash('sha256').update(b).digest('hex')});
  }));
  for(const r of results)if(r.status==='rejected')console.log(r.reason.message);
  fs.writeFileSync(manifestPath,JSON.stringify(manifest,null,2));
  console.log(`HD: ${manifest.images.filter(r=>r.width>260).length}/${manifest.images.length}`);
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
