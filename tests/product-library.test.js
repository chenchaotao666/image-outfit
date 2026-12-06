const test=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const {createApi}=require('../server/api');
const {openDatabase}=require('../server/database');

test('衣物库管理员发布两个款色，入柜保留原图，渠道随后台更新',async t=>{
  const db=openDatabase(':memory:');
  const server=http.createServer(createApi({outfitAdminPassword:'catalog-test'},undefined,db));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(()=>{db.close();resolve();})));
  const base='http://127.0.0.1:'+server.address().port+'/api';
  const admin='Basic '+Buffer.from('admin:catalog-test').toString('base64');
  const req=(url,method='GET',body,auth='')=>fetch(base+url,{method,headers:{Authorization:auth,'Content-Type':'application/json'},body:body&&JSON.stringify(body)});
  const token='Bearer '+(await (await req('/session','POST',{})).json()).token;
  const root='/admin/outfits/catalog';
  assert.equal((await req(root)).status,401);
  assert.match(await (await req(root,'GET',null,admin)).text(),/表格批量导入/);
  const pic=fs.readFileSync(path.resolve(__dirname,'../miniprogram/assets/member/concierge.jpg'));
  const data={name:'牛津衬衫',category:'上装',subcategory:'衬衫',brand:'夏木',sku:'ABC',shade:'蓝',color:'蓝色',fabric:'棉',source:'商家目录',seasons:['夏季'],photo:'data:image/jpeg;base64,'+pic.toString('base64'),channels:[{name:'商家',url:'https://example.com/one',price:'399'}]};
  const create=await req(root+'/import','POST',data,admin);assert.equal(create.status,200);
  let row=await create.json();const id=row.id;
  const pub='/product-library',media='/catalog-images/'+id+'/photo';
  assert.equal((await req(media)).status,404);
  assert.equal((await req(pub+'/'+id+'/import','POST',{},token)).status,404);
  async function edit(patch){
    const res=await req(root+'/products/'+id,'PUT',{...row,...patch},admin);assert.equal(res.status,200);row=await res.json();
  }
  await edit({published:true});
  const second=await (await req(root+'/products','POST',{...data,shade:'白',color:'白色',published:true},admin)).json();
  assert.notEqual(second.id,id);
  const list=await (await req(pub+'?category='+encodeURIComponent('上装')+'&color='+encodeURIComponent('蓝色')+'&season='+encodeURIComponent('夏季'),'GET',null,token)).json();
  assert.deepEqual(list.rows.map(r=>r.id),[id]);
  const snapshot=await (await req(pub+'/'+id+'/import','POST',{},token)).json();
  assert.equal(snapshot.catalogProductId,id);assert.equal(snapshot.color,'蓝色');assert.equal(snapshot.price,undefined);assert.equal(snapshot.purchaseDate,undefined);
  const saved='/wardrobe/photos/'+snapshot.photoId;
  assert.deepEqual(Buffer.from(await (await req(saved)).arrayBuffer()),pic);
  await edit({channels:[{name:'旗舰店',url:'https://example.com/new',price:'450'}]});
  const channels=await (await req(pub+'/'+id+'/channels','GET',null,token)).json();
  assert.equal(channels.channels[0].url,'https://example.com/new');
  const rep=await (await req(root+'/import','POST',{...data,photo:undefined,name:'更新名称'},admin)).json();
  assert.equal(rep.id,id);assert.equal(rep.published,false);
  assert.equal((await req(media)).status,404);assert.equal((await req(saved)).status,200);
  assert.equal((await (await req(pub+'/'+id+'/channels','GET',null,token)).json()).published,false);
  assert.equal((await req(root+'/categories','PUT',{'上装':['毛衣']},admin)).status,400);
  assert.equal((await req(root+'/products/'+id,'PUT',{...row,published:true},admin)).status,409);
  const result=await (await req(root+'/products?q=abc&status=0&category='+encodeURIComponent('上装'),'GET',null,admin)).json();
  assert.deepEqual(result.rows.map(r=>r.id),[id]);assert.equal(result.total,1);
  assert.equal((await req(root+'/products/'+id,'DELETE',{version:row.version},admin)).status,409);
  assert.equal((await req(root+'/products/'+id,'DELETE',{version:rep.version},admin)).status,200);
  assert.equal((await req(pub+'/'+id,'GET',null,token)).status,404);
  assert.equal((await req('/catalog-images/'+second.id+'/photo')).status,200);
  assert.equal((await req(saved)).status,200);
});

test('衣物库按款色标注已入柜，用户的购入价与购买日期独立',async t=>{
  const actions=require('../miniprogram/packages/wardrobe/pages/manager/catalog-actions');
  const api=require('../miniprogram/shared/account-api'),store=require('../miniprogram/shared/closet-store');
  const state={items:[{catalogProductId:'white',price:'360',purchaseDate:'2026-12-02'}]};
  t.mock.method(store,'read',()=>state);t.mock.method(store,'addItem',row=>state.items.push(row));
  t.mock.method(api,'cachedUser',()=>'owner');
  t.mock.method(api,'call',async()=>({name:'蓝色衬衫',catalogProductId:'blue',photoId:'photo',color:'蓝色'}));
  const page={data:{catRows:[{id:'white',owned:true},{id:'blue'}],catProduct:{id:'blue'}},setData(o){Object.assign(this.data,o);},refresh(){},toast(){}};
  await actions.catalogAdd.call(page);await actions.catalogAdd.call(page);
  assert.equal(state.items.length,2);assert.equal(state.items[0].price,'360');assert.equal(state.items[1].price,undefined);
  assert.equal(page.data.catRows[1].owned,true);
});
