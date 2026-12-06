const test=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const {createApi}=require('../server/api');
const {recommendations}=require('../server/wardrobe/reference-library');
const slots=[{family:'上装',subcategory:'衬衫',color:'白色'},{family:'下装',subcategory:'西裤',color:'黑色'}];
const items=slots.map((s,i)=>({...s,id:'piece-'+i}));

test('搭配页直接读取衣橱，接口返回空列表后仍展示可用组合',async t=>{
  const actions=require('../miniprogram/packages/wardrobe/pages/manager/reference-actions');
  const store=require('../miniprogram/shared/closet-store');
  const api=require('../miniprogram/shared/account-api');
  t.mock.method(store,'read',()=>({looks:[],calendar:[],items:items.map(i=>({...i,category:i.family,image:i.id+'.jpg'}))}));
  let finish;
  t.mock.method(api,'call',()=>new Promise(resolve=>{finish=resolve;}));
  const page={data:{},setData(delta){Object.assign(this.data,delta);}};
  const loading=actions.loadReferences.call(page);
  const verify=()=>assert.deepEqual(page.data.referenceCards[0].items.map(i=>i.image),['piece-0.jpg','piece-1.jpg']);
  verify();finish({cards:[]});await loading;verify();
});

test('图库发布后可匹配，下架同时撤回公开图片和推荐',async t=>{
  const handler=createApi({outfitAdminPassword:'test-only'});
  const server=http.createServer(handler);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const root='http://127.0.0.1:'+server.address().port+'/api';
  const admin='Basic '+Buffer.from('admin:test-only').toString('base64');
  const req=(path,method='GET',data,auth='')=>fetch(root+path,{method,headers:{Authorization:auth,'Content-Type':'application/json'},body:data && JSON.stringify(data)});
  assert.equal((await req('/admin/outfits')).status,401);
  assert.match(await (await req('/admin/outfits','GET',undefined,admin)).text(),/搭配参考图库/);
  const photo='data:image/jpeg;base64,'+Buffer.from([255,216,255,217]).toString('base64');
  const upload=await req('/admin/outfits/library','POST',{title:'黑白通勤',photo,thumb:photo},admin);
  assert.equal(upload.status,201);
  const {id}=await upload.json();
  const image='/outfit-images/'+id+'/thumb';
  assert.equal((await req(image)).status,404);
  const update=(version,published)=>req('/admin/outfits/library/'+id,'PUT',{title:'黑白通勤',slots,version,published},admin);
  assert.equal((await update(1,true)).status,200);
  assert.equal((await update(1,false)).status,409);
  assert.equal((await req(image)).headers.get('content-type'),'image/jpeg');
  const search=await (await req('/admin/outfits/library/page?status=1&category='+encodeURIComponent('下装')+'&q='+encodeURIComponent('通勤'),'GET',undefined,admin)).json();
  assert.deepEqual(search.rows.map(r=>r.id),[id]);
  assert.equal(search.counts.published,1);
  const {token}=await (await req('/session','POST',{})).json();
  const feed=async()=> (await (await req('/outfit-recommendations','POST',{items},'Bearer '+token)).json()).cards;
  const [card]=await feed();assert.deepEqual(card.photos,[id]);assert.deepEqual(card.ids,items.map(i=>i.id));
  assert.equal((await update(2,false)).status,200);
  assert.equal((await req(image)).status,404);const [wardrobeOnly]=await feed();assert.deepEqual(wardrobeOnly.photos,[]);assert.equal(wardrobeOnly.key,card.key);
  const remove=v=>req('/admin/outfits/library/'+id,'DELETE',{version:v},admin);
  assert.equal((await remove(2)).status,409);
  assert.equal((await remove(3)).status,200);
  assert.equal((await req('/admin/outfits/'+id+'/photo','GET',undefined,admin)).status,404);
});

test('推荐按单品匹配，每组最多二十张，刷新优先展示未看组合',()=>{
  const refs=Array.from({length:24},(_,i)=>({id:'ref'+i,title:'组合',slots}));
  const pieces=[...items,{...items[0],id:'alternative'}];
  const cards=recommendations(refs,pieces);
  assert.equal(cards.length,2);assert.equal(cards[0].photos.length,20);
  assert.equal(recommendations(refs,pieces,[cards[0].key])[0].key,cards[1].key);
  const unmatched=recommendations(refs,[{...items[0],family:'鞋'},items[1]]);
  assert.deepEqual(unmatched,[]);
  const extras=['外套','鞋','包','配饰','裙装'].map(family=>({id:family,family}));
  const [pair]=recommendations([{id:'full',title:'整套穿搭',slots:[...slots,...extras]}],[...items,...extras]);
  assert.deepEqual(pair.ids,items.map(i=>i.id));assert.deepEqual(pair.photos,['full']);
  assert.deepEqual(recommendations([],extras),[]);
  assert.deepEqual(recommendations([],[]),[]);
});
