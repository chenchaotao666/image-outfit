const {wardrobeCombinations,pairFamilies}=require('../../miniprogram/shared/wardrobe-combinations');
const crypto = require('node:crypto');
const {ApiError} = require('../contract');
const {groups, colors} = require('../../miniprogram/packages/wardrobe/utils/garment-catalog');

function library(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS reference_outfits (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, slots TEXT NOT NULL DEFAULT '[]',
    tags TEXT NOT NULL DEFAULT '', published INTEGER NOT NULL DEFAULT 0,
    version INTEGER NOT NULL DEFAULT 1, photo BLOB NOT NULL, thumb BLOB NOT NULL)`);
  if(!db.prepare('PRAGMA table_info(reference_outfits)').all().some(c=>c.name==='updated'))
    db.exec('ALTER TABLE reference_outfits ADD COLUMN updated INTEGER');
  return {
    page(params){
      const terms=[],args=[];
      const q=(params.get('q')||'').trim().slice(0,200);
      if(q){terms.push("instr(lower(title||' '||tags||' '||slots),lower(?))>0");args.push(q);}
      if(['0','1'].includes(params.get('status'))){terms.push('published=?');args.push(Number(params.get('status')));}
      if(params.get('category')){
        terms.push("EXISTS (SELECT 1 FROM json_each(slots) WHERE json_extract(value,'$.family')=?)");args.push(params.get('category'));
      }
      const where=terms.length?' WHERE '+terms.join(' AND '):'';
      const total=db.prepare('SELECT count(*) AS n FROM reference_outfits'+where).get(...args).n;
      const size=[10,25,50].includes(Number(params.get('size')))?Number(params.get('size')):10;
      const pages=Math.max(1,Math.ceil(total/size)),page=Math.max(1,Math.min(pages,parseInt(params.get('page'),10)||1));
      const rows=db.prepare('SELECT id,title,slots,tags,published,updated,version FROM reference_outfits'+where+' ORDER BY updated DESC,rowid DESC LIMIT ? OFFSET ?')
        .all(...args,size,(page-1)*size).map(r=>({...r,slots:JSON.parse(r.slots)}));
      const counts=db.prepare('SELECT count(*) AS total,coalesce(sum(published),0) AS published FROM reference_outfits').get();
      return {rows,total,page,pages,counts};
    },
    remove(id,version){
      if(!db.prepare('DELETE FROM reference_outfits WHERE id=? AND version=?').run(id,version??0).changes)
        throw new ApiError('CONFLICT','图片已更新或删除，请刷新后重试',409);
      return {id};
    },
    list(publicOnly = false) {
      return db.prepare('SELECT id,title,slots,tags,published,version FROM reference_outfits ' +
        (publicOnly ? 'WHERE published=1 ' : '') + 'ORDER BY rowid DESC').all()
        .map(row => ({...row,slots:JSON.parse(row.slots)}));
    },
    image(id, thumb, admin) {
      return db.prepare('SELECT '+(thumb?'thumb':'photo')+' AS bytes FROM reference_outfits WHERE id=?'+(admin?'':' AND published=1')).get(id);
    },
    upload(input) {
      function jpeg(value) {
        if(typeof value !== 'string' || !value.startsWith('data:image/jpeg;base64,')) throw new ApiError('IMAGE','请选择照片');
        const b=Buffer.from(value.slice(23),'base64');
        if(b.length<4 || b.length>6*1024*1024 || b.readUInt16BE(0)!==0xffd8 || b.readUInt16BE(b.length-2)!==0xffd9) throw new ApiError('IMAGE','JPEG 图片无效或过大');
        return b;
      }
      const id=crypto.randomUUID();
      db.prepare('INSERT INTO reference_outfits(id,title,photo,thumb,updated) VALUES(?,?,?,?,?)')
        .run(id,String(input.title||'未命名').slice(0,80),jpeg(input.photo),jpeg(input.thumb),Date.now());
      return {id};
    },
    update(id,input) {
      const title=String(input.title||'').trim().slice(0,80);
      const slots=input.slots;
      if(!title || !Array.isArray(slots) || slots.length>8 || (input.published && slots.length<2) ||
        slots.some(s=>!s || !Object.hasOwn(groups,s.family) || (s.subcategory && !groups[s.family].includes(s.subcategory)) || (s.color && !Object.hasOwn(colors,s.color)))) throw new ApiError('TAGS','请填写标题和有效的单品标签，发布至少需要两件单品');
      const changed=db.prepare('UPDATE reference_outfits SET title=?,slots=?,tags=?,published=?,updated=?,version=version+1 WHERE id=? AND version=?')
        .run(title,JSON.stringify(slots.map(({family,subcategory,color})=>({family,subcategory,color}))),String(input.tags||'').slice(0,150),input.published?1:0,Date.now(),id,input.version);
      if(!changed.changes) throw new ApiError('CONFLICT','内容已更新，请刷新后重试',409);
      return {id,version:input.version+1};
    }
  };
}

function recommendations(refs,items,recent=[]) {
  const wardrobes=new Map();
  for(const item of items) {
    if(item && typeof item.id==='string' && Object.hasOwn(groups,item.family)) {
      if(!wardrobes.has(item.family)) wardrobes.set(item.family,[]);
      wardrobes.get(item.family).push(item);
    }
  }
  const candidates=new Map();
  for(const ref of refs) {
    if(!pairFamilies.every(family=>ref.slots.some(slot=>slot.family===family)))continue;
    const options=pairFamilies.map(family=>ref.slots.filter(slot=>slot.family===family).flatMap(slot=>(wardrobes.get(slot.family)||[]).map(item=>{
      const color=String(item.color||'').replace(/色$/,'');
      const target=String(slot.color||'').replace(/色$/,'');
      const shade=Boolean(color && target && (color.includes(target)||target.includes(color)));
      const kind=Boolean(slot.subcategory && slot.subcategory===item.subcategory);
      return {id:item.id,score:1+3*kind+2*shade,rank:Math.random(),valid:(!slot.subcategory&&!slot.color)||kind||shade};
    }).filter(x=>x.valid)).sort((a,b)=>b.score-a.score||b.rank-a.rank));
    if(!options.length || options.some(x=>!x.length))continue;
    let paths=[{ids:[],score:0}];
    for(const choices of options){
      paths=paths.flatMap(p=>choices.filter(c=>!p.ids.includes(c.id)).slice(0,8)
        .map(c=>({ids:[...p.ids,c.id],score:p.score+c.score,tie:Math.random()})))
        .sort((a,b)=>b.score-a.score||b.tie-a.tie).slice(0,16);
    }
    for(const p of paths){
      const key=JSON.stringify([...p.ids].sort());
      if(!candidates.has(key))candidates.set(key,{key,ids:p.ids,matches:new Map(),rank:Math.random()});
      const card=candidates.get(key);
      const score=p.score/options.length;
      if(!card.matches.has(ref.id) || card.matches.get(ref.id).score<score)
        card.matches.set(ref.id,{id:ref.id,title:ref.title,score});
    }
  }
  for(const card of wardrobeCombinations(items,recent)){
    if(!candidates.has(card.key))candidates.set(card.key,{...card,matches:new Map()});
  }
  const seen=new Set(recent);
  return [...candidates.values()].map(({matches,...card})=>{
    const photos=[...matches.values()].sort((a,b)=>b.score-a.score).slice(0,20);
    return {...card,title:photos[0]?.title || card.title,photos:photos.map(p=>p.id),score:photos[0]?.score || 0};
  }).sort((a,b)=>Number(seen.has(a.key))-Number(seen.has(b.key))||b.score-a.score||b.rank-a.rank).slice(0,80);
}
module.exports={library,recommendations};
