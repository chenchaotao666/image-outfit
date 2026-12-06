const {randomUUID,createHash}=require('node:crypto');
const {ApiError}=require('../contract');
const {groups,choices}=require('../../miniprogram/packages/wardrobe/utils/garment-catalog');
const fail=msg=>{throw new ApiError('INVALID_PRODUCT',msg);};
function field(value,max=160){
  if(value==null)return '';
  if(typeof value!=='string'||value.length>max)fail('字段格式或长度不正确');
  return value.trim();
}
function channels(input=[]){
  if(!Array.isArray(input)||input.length>12)fail('每个款色最多关联 12 个渠道');
  return input.map(row=>{
    if(!row||typeof row!=='object')fail('渠道格式不正确');
    const name=field(row.name),url=field(row.url,2048),appId=field(row.appId),path=field(row.path,1024),price=field(row.price,16);
    if(!name||(!url&&!appId))fail('请填写渠道名称及商品链接或小程序信息');
    if(url){let link;try{link=new URL(url);}catch{fail('商品链接无效');}
      if(!['http:','https:'].includes(link.protocol)||link.username||link.password)fail('请输入 HTTP 或 HTTPS 商品链接');}
    if((appId||path)&&(!/^wx[a-zA-Z0-9]{16}$/.test(appId)||!path))fail('请填写完整的小程序 AppID 和商品路径');
    if(price&&!/^\d+(\.\d{1,2})?$/.test(price))fail('参考价格式不正确');
    return {name,url,appId,path,price,active:row.active!==false};
  });
}
function productLibrary(db){
  db.exec(`CREATE TABLE IF NOT EXISTS catalog_media(hash TEXT PRIMARY KEY,bytes BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS catalog_products(id TEXT PRIMARY KEY,data TEXT NOT NULL,identity TEXT UNIQUE,
    photo TEXT,thumb TEXT,published INTEGER NOT NULL DEFAULT 0,version INTEGER NOT NULL,updated INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS catalog_public ON catalog_products(published,updated DESC,id);
    CREATE TABLE IF NOT EXISTS catalog_categories(singleton INTEGER PRIMARY KEY,data TEXT NOT NULL);`);
  const sql=s=>db.prepare(s);
  function categories(){
    const stored=sql('SELECT data FROM catalog_categories WHERE singleton=1').get();
    return stored?JSON.parse(stored.data):groups;
  }
  function setCategories(input){
    if(!input || Array.isArray(input)||typeof input!=='object'||!Object.keys(input).length||Object.keys(input).length>60)fail('分类格式不正确');
    for(const [family,children] of Object.entries(input)){
      if(!field(family,40)||family!==family.trim()||['__proto__','constructor','prototype'].includes(family)||!Array.isArray(children)||children.length>120||children.some(c=>!field(c,40)||c!==c.trim())||new Set(children).size!==children.length)fail('请检查分类和子类名称');
    }
    for(const r of all(true))if(!input[r.category]?.includes(r.subcategory))fail('请先调整或下架使用该分类的款色');
    sql('INSERT OR REPLACE INTO catalog_categories VALUES(1,?)').run(JSON.stringify(input));
  }
  function putImage(uri){
    if(typeof uri!=='string'||!uri.startsWith('data:image/jpeg;base64,'))fail('图片须为 JPEG');
    const b=Buffer.from(uri.slice(23),'base64');
    if(b.length<4||b.length>6*1024*1024||b.readUInt16BE(0)!==0xffd8||b.readUInt16BE(b.length-2)!==0xffd9)fail('图片无效或超过 6 MB');
    const hash=createHash('sha256').update(b).digest('hex');
    sql('INSERT OR IGNORE INTO catalog_media VALUES(?,?)').run(hash,b);return hash;
  }
  function unpack(r){if(r)return {...JSON.parse(r.data),id:r.id,published:!!r.published,version:r.version,updated:r.updated,hasPhoto:!!r.photo};}
  function all(pub=false){return sql('SELECT * FROM catalog_products '+(pub?'WHERE published=1 ':'')+'ORDER BY updated DESC,id').all().map(unpack);}
  function browse(params){
    const terms=['published=1'],args=[];
    for(const key of ['category','subcategory','color','brand']){
      const value=params.get(key);
      if(value){terms.push("json_extract(data,'$."+key+"')=?");args.push(value);}
    }
    if(params.get('season')){
      terms.push("EXISTS(SELECT 1 FROM json_each(data,'$.seasons') WHERE value=?)");args.push(params.get('season'));
    }
    const offset=Math.min(2147483647,Math.max(0,parseInt(params.get('offset'),10)||0));
    const rows=sql("SELECT id,json_extract(data,'$.name') AS name,json_extract(data,'$.color') AS color FROM catalog_products WHERE "+
      terms.join(' AND ')+' ORDER BY updated DESC,id LIMIT 41 OFFSET ?').all(...args,offset);
    const values=key=>sql("SELECT DISTINCT json_extract(data,'$."+key+"') AS value FROM catalog_products WHERE published=1 AND json_extract(data,'$."+key+"')<>'' ORDER BY value").all().map(row=>row.value);
    return {rows:rows.slice(0,40),more:rows.length>40,categories:categories(),colors:values('color'),brands:values('brand'),seasons:choices.season};
  }
  function get(id){return unpack(sql('SELECT * FROM catalog_products WHERE id=?').get(id));}
  function adminPage(params){
    const terms=[],args=[];
    const q=(params.get('q')||'').trim().slice(0,200);
    if(q){
      terms.push('('+['name','sku','brand','shade','source'].map(k=>"instr(lower(json_extract(data,'$."+k+"')),lower(?))>0").join(' OR ')+')');
      args.push(...Array(5).fill(q));
    }
    if(['0','1'].includes(params.get('status'))){terms.push('published=?');args.push(Number(params.get('status')));}
    if(params.get('category')){terms.push("json_extract(data,'$.category')=?");args.push(params.get('category'));}
    const where=terms.length?' WHERE '+terms.join(' AND '):'';
    const total=sql('SELECT count(*) AS n FROM catalog_products'+where).get(...args).n;
    const size=[10,25,50].includes(Number(params.get('size')))?Number(params.get('size')):10;
    const pages=Math.max(1,Math.ceil(total/size));
    const page=Math.min(pages,Math.max(1,parseInt(params.get('page'),10)||1));
    const rows=sql('SELECT * FROM catalog_products'+where+' ORDER BY updated DESC,id LIMIT ? OFFSET ?').all(...args,size,(page-1)*size).map(unpack);
    const counts=sql('SELECT count(*) AS total,coalesce(sum(published),0) AS published FROM catalog_products').get();
    return {rows,total,page,pages,counts};
  }
  function remove(id,version){
    const row=sql('SELECT photo,thumb FROM catalog_products WHERE id=?').get(id);
    if(!row)throw new ApiError('NOT_FOUND','款色已删除',404);
    db.exec('BEGIN');
    try{
      if(!sql('DELETE FROM catalog_products WHERE id=? AND version=?').run(id,version??0).changes)
        throw new ApiError('CONFLICT','款色已更新，请刷新后重新确认删除',409);
      for(const hash of new Set([row.photo,row.thumb].filter(Boolean)))
        sql('DELETE FROM catalog_media WHERE hash=? AND NOT EXISTS(SELECT 1 FROM catalog_products WHERE photo=? OR thumb=?)').run(hash,hash,hash);
      db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error;}
    return {id};
  }
  function save(input,id,merge=false){
    const cat=categories(),data={};
    for(const key of ['name','source','sku','shade','category','subcategory','color','brand','fabric'])data[key]=field(input[key]);
    const identity=data.source&&data.sku&&data.shade?JSON.stringify([data.source,data.sku,data.shade]):null;
    const match=identity && sql('SELECT id FROM catalog_products WHERE identity=?').get(identity);
    if(match && match.id!==id){if(merge&&!id)id=match.id;else fail('来源、款号和色号已存在');}
    const old=id && sql('SELECT * FROM catalog_products WHERE id=?').get(id);
    if(id&&!old)throw new ApiError('NOT_FOUND','款色不存在',404);
    if(old&&!merge&&old.version!==input.version)throw new ApiError('CONFLICT','款色已更新，请刷新后编辑',409);
    data.seasons=input.seasons||[];
    if(!Array.isArray(data.seasons)||data.seasons.some(s=>!choices.season.includes(s)))fail('季节格式不正确');
    data.channels=channels(input.channels ?? (merge && old ? JSON.parse(old.data).channels : []));
    const published=merge?false:input.published===true;
    if(published&&(!data.name||!cat[data.category]?.includes(data.subcategory)||!(input.photo||old?.photo)))fail('发布前请填写名称、有效分类和子类，并上传图片');
    db.exec('BEGIN');
    try{
      const photo=input.photo?putImage(input.photo):old?.photo||null;
      const thumb=input.photo?(input.thumb?putImage(input.thumb):photo):old?.thumb||null;
      id=id||randomUUID();
      sql('INSERT INTO catalog_products VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,identity=excluded.identity,photo=excluded.photo,thumb=excluded.thumb,published=excluded.published,version=excluded.version,updated=excluded.updated')
        .run(id,JSON.stringify(data),identity,photo,thumb,+published,(old?.version||0)+1,Date.now());
      db.exec('COMMIT');return get(id);
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  function image(id,type,admin=false){
    return sql('SELECT m.bytes FROM catalog_products p JOIN catalog_media m ON m.hash=p.'+(type==='thumb'?'thumb':'photo')+' WHERE p.id=?'+(admin?'':' AND p.published=1')).get(id)?.bytes;
  }
  return {categories,setCategories,all,get,save,image,browse,adminPage,remove};
}
module.exports={productLibrary};
