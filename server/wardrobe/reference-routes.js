const crypto=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const {ApiError}=require('../contract');
const {groups,colors}=require('../../miniprogram/packages/wardrobe/utils/garment-catalog');
const base='/api/admin/outfits';
async function serve(req,res,url,config,library,body,send,products){
  const admin=url===base || url.startsWith(base+'/');
  if(!admin && !url.startsWith('/api/outfit-images/'))return false;
  if(admin){
    if(!config.outfitAdminPassword)throw new ApiError('DISABLED','管理入口未启用',404);
    const hash=value=>crypto.createHash('sha256').update(value).digest();
    const expected='Basic '+Buffer.from('admin:'+config.outfitAdminPassword).toString('base64');
    if(!crypto.timingSafeEqual(hash(req.headers.authorization||''),hash(expected))){
      res.writeHead(401,{'WWW-Authenticate':'Basic realm="Outfit library", charset="UTF-8"','Cache-Control':'no-store'});res.end();return true;
    }
  }
  const route=admin?url.slice(base.length):url.slice('/api/outfit-images'.length);
  if(admin && await require('./product-routes').admin(req,res,route,products,body,send))return true;
  const media=route.match(/^\/([a-f0-9-]{36})\/(photo|thumb)$/);
  if(req.method==='GET' && media){
    const image=library.image(media[1],media[2]==='thumb',admin);
    if(!image)throw new ApiError('NOT_FOUND','图片已下架',404);
    res.writeHead(200,{'Content-Type':'image/jpeg','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(Buffer.from(image.bytes));return true;
  }
  if(admin && route==='/admin.css' && req.method==='GET'){
    res.writeHead(200,{'Content-Type':'text/css; charset=utf-8','Cache-Control':'no-store'});res.end(fs.readFileSync(path.join(__dirname,'admin.css')));return true;
  }
  if(admin && req.method==='GET' && ['', '/', '/admin.js'].includes(route)){
    const js=route==='/admin.js';
    res.writeHead(200,{'Content-Type':(js?'text/javascript':'text/html')+'; charset=utf-8','Cache-Control':'no-store',
      'Content-Security-Policy':"default-src 'self'; style-src 'self'; img-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'"});
    res.end(fs.readFileSync(path.join(__dirname,js?'reference-admin.js':'reference-admin.html')));return true;
  }
  if(admin && route==='/preview' && req.method==='POST'){
    const {slots}=await body(req,16384);
    if(!Array.isArray(slots)||slots.length>8)throw new ApiError('TAGS','请先添加单品');
    const items=slots.map((s,index)=>({...s,id:String(index)}));
    const refs=library.list(true);
    const cards=require('./reference-library').recommendations(refs,items);
    send(res,200,{matches:cards.filter(card=>card.photos.length).map(card=>({pieces:card.ids.map(id=>[items[id].color,items[id].subcategory || items[id].family].filter(Boolean).join('')).join('、'),photos:card.photos.map(id=>refs.find(r=>r.id===id).title)}))});
    return true;
  }
  if(admin && route==='/library' && req.method==='GET')send(res,200,{rows:library.list(),groups,colors:Object.keys(colors)});
  else if(admin && route==='/library/page' && req.method==='GET')send(res,200,{...library.page(new URL(req.url,'http://localhost').searchParams),groups,colors:Object.keys(colors)});
  else if(admin && route==='/library' && req.method==='POST')send(res,201,library.upload(await body(req)));
  else if(admin && /^\/library\/[a-f0-9-]{36}$/.test(route) && req.method==='DELETE')send(res,200,library.remove(route.split('/').pop(),(await body(req)).version));
  else if(admin && /^\/library\/[a-f0-9-]{36}$/.test(route) && req.method==='PUT')send(res,200,library.update(route.split('/').pop(),await body(req)));
  else throw new ApiError('NOT_FOUND','页面不存在',404);
  return true;
}
module.exports={serve};
