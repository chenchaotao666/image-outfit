const {ApiError}=require('../contract');
const fs=require('node:fs'),path=require('node:path');
const {choices}=require('../../miniprogram/packages/wardrobe/utils/garment-catalog');
function missing(){throw new ApiError('NOT_FOUND','衣物库单品不存在或已下架',404);}
function picture(res,bytes){
  if(!bytes)missing();res.writeHead(200,{'Content-Type':'image/jpeg','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(Buffer.from(bytes));
}
async function admin(req,res,route,db,body,send){
  if(!route.startsWith('/catalog'))return false;
  const m=route.match(/^\/catalog\/products\/([\w-]+)(?:\/(photo|thumb))?$/);
  if(req.method==='GET' && ['/catalog','/catalog/admin.js'].includes(route)){
    const js=route.endsWith('.js');
    res.writeHead(200,{'Content-Type':(js?'text/javascript':'text/html')+'; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'self'; style-src 'self'; img-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'"});
    res.end(fs.readFileSync(path.join(__dirname,'product-admin.'+(js?'js':'html'))));return true;
  }
  if(m?.[2]&&req.method==='GET')picture(res,db.image(m[1],m[2],true));
  else if(route==='/catalog/data'&&req.method==='GET')send(res,200,{rows:db.all(),categories:db.categories(),seasons:choices.season,colors:choices.color});
  else if(route==='/catalog/options'&&req.method==='GET')send(res,200,{categories:db.categories(),seasons:choices.season});
  else if(route==='/catalog/products'&&req.method==='GET')send(res,200,db.adminPage(new URL(req.url,'http://localhost').searchParams));
  else if(route==='/catalog/categories'&&req.method==='PUT'){db.setCategories(await body(req,64000));send(res,200,{ok:true});}
  else if(route==='/catalog/products'&&req.method==='POST')send(res,201,db.save(await body(req)));
  else if(route==='/catalog/import'&&req.method==='POST')send(res,200,db.save(await body(req),null,true));
  else if(m&&!m[2]&&req.method==='PUT')send(res,200,db.save(await body(req),m[1]));
  else if(m&&!m[2]&&req.method==='DELETE')send(res,200,db.remove(m[1],(await body(req)).version));
  else missing();return true;
}
function publicData(req,res,url,db,owner,database,send){
  if(!url.startsWith('/api/product-library'))return false;
  const params=new URL(req.url,'http://localhost').searchParams;
  if(url==='/api/product-library'&&req.method==='GET'){
    send(res,200,db.browse(params));return true;
  }
  const m=url.match(/^\/api\/product-library\/([\w-]+)(?:\/(import|channels))?$/);
  const r=m&&db.get(m[1]);
  if(!r)missing();
  if(m[2]==='channels'&&req.method==='GET'){send(res,200,{published:r.published,channels:r.published?r.channels:[]});return true;}
  if(!r.published)missing();
  const {name,brand,category,subcategory,color,fabric,seasons,shade,sku}=r;
  const attrs={name,brand,category,subcategory,color,fabric,seasons};
  if(!m[2]&&req.method==='GET')send(res,200,{...attrs,shade,sku,channels:r.channels,id:r.id});
  else if(m[2]==='import'&&req.method==='POST'){
    const img=database.savePhoto(owner,'image/jpeg',Buffer.from(db.image(r.id,'photo')));
    send(res,200,{...attrs,catalogProductId:r.id,catalogVersion:r.version,catalogSku:sku,catalogShade:shade,catalogSource:r.source,photoId:img.id});
  }else missing();
  return true;
}
module.exports={admin,publicData,picture};
