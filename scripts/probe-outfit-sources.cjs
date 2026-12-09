const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const exec=promisify(execFile);
const cache=path.join(os.tmpdir(),'image-outfit-sources');fs.mkdirSync(cache,{recursive:true});
const sites={musinsa:'https://www.musinsa.com/snap/main/recommend?gf=A',codibook:'https://en.codibook.net/codi',vogue_gallery:'https://www.vogue.com/slideshow/the-best-street-style-photos-from-the-spring-2027-shows-in-paris',mrporter:'https://www.mrporter.com/en-us/hub/what-to-wear/',zalando:'https://www.zalando.co.uk/'};
(async()=>{await Promise.allSettled(Object.entries(sites).map(async([name,url])=>{
 try{const r=await exec('curl.exe',['-L','--fail','--connect-timeout','30','--max-time','65','-sS',url,'-o',path.join(cache,name+'.html')],{windowsHide:true});
 const s=fs.readFileSync(path.join(cache,name+'.html'),'utf8');console.log(name,s.length,s.match(/<title[^>]*>(.*?)<\/title>/s)?.[1]);
 }catch(e){console.log(name,'ERROR',e.stderr||e.message);}
}));})();
