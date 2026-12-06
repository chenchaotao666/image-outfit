'use strict';
const base='/api/admin/outfits/catalog';
const el=id=>document.getElementById(id);
function status(message){
  const target=document.querySelector('dialog[open] .notice')||el('status');
  target.textContent=message;
}
function showDialog(id){
  const dialog=el(id);dialog.querySelector('.notice').textContent='';dialog.showModal();dialog.scrollTop=0;
}
document.querySelectorAll('[data-close]').forEach(button=>button.onclick=()=>button.closest('dialog').close());
let page=1,filter='',requestNumber=0,pendingDelete;

const labels={name:'单品名称',category:'大类',subcategory:'子类',brand:'品牌',sku:'商家款号',shade:'色号 / 款色',color:'主色',fabric:'材质',source:'资料来源'};
let library,current,previewUrl;
async function request(path,method='GET',data){
  const res=await fetch(base+path,{method,headers:{'Content-Type':'application/json'},body:data&&JSON.stringify(data)});
  const value=await res.json();if(!res.ok)throw Error(value.error?.message||'请求失败');return value;
}
function handle(fn){return async e=>{const button=e.currentTarget;button.disabled=true;try{await fn();}catch(err){status(err.message);}finally{button.disabled=false;}};}
function control(parent,label,options){
  const box=document.createElement('label');box.append(label);
  const input=document.createElement(options?'select':'input');
  input.setAttribute('aria-label',label);
  if(options)setOptions(input,options);
  box.append(input);parent.append(box);return input;
}
function setOptions(node,values){node.replaceChildren(...['',...values].map(v=>new Option(v||'请选择',v)));}
const fields={};
for(const [key,label] of Object.entries(labels))fields[key]=control(el('fields'),label,['category','subcategory'].includes(key)?[]:null);
function updateSubs(){setOptions(fields.subcategory,library.categories[fields.category.value]||[]);}
fields.category.onchange=updateSubs;
function addChannel(row={}){
  const box=document.createElement('fieldset'),grid=document.createElement('div');grid.className='fields';box.append(grid);
  for(const [k,label] of Object.entries({name:'平台 / 店铺',url:'商品分享链接',price:'参考价（元）',appId:'店铺小程序 AppID',path:'商品页面路径'})){
    const input=control(grid,label);input.dataset.key=k;input.value=row[k]||'';
  }
  const active=control(box,'渠道有效');active.type='checkbox';active.checked=row.active!==false;active.dataset.key='active';
  for(const [text,fn] of [['设为首选',()=>el('channels').prepend(box)],['移除渠道',()=>box.remove()]]){
    const btn=document.createElement('button');btn.textContent=text;btn.onclick=fn;box.append(btn);
  }
  el('channels').append(box);
}
function textElement(tag,value){
  const node=document.createElement(tag);node.textContent=value;return node;
}
function rowButton(label,fn){
  const button=textElement('button',label);button.onclick=fn;return button;
}
function renderList(data){
  const list=el('list');list.replaceChildren();
  for(const row of data.rows){
    const tr=list.insertRow();
    const product=tr.insertCell().appendChild(document.createElement('div'));product.className='product';
    if(row.hasPhoto){
      const img=new Image();img.alt='';img.src=base+'/products/'+row.id+'/thumb?v='+row.version;product.append(img);
    }else product.append(Object.assign(document.createElement('span'),{className:'no-photo'}));
    const name=document.createElement('div');name.append(textElement('strong',row.name||'未命名款色'),textElement('small',row.shade||row.color||'—'));product.append(name);
    tr.insertCell().textContent=[row.category,row.subcategory].filter(Boolean).join(' / ')||'—';
    tr.insertCell().append(textElement('div',row.brand||'—'),textElement('small',row.sku||'—'));
    tr.insertCell().textContent=row.channels.length+' 个';
    const badge=textElement('span',row.published?'已发布':'草稿');badge.className='state'+(row.published?' live':'');tr.insertCell().append(badge);
    const date=new Date(row.updated);
    tr.insertCell().append(textElement('div',date.toLocaleDateString('zh-CN')),textElement('small',date.toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})));
    const ops=tr.insertCell();ops.className='row-actions';
    const del=rowButton('删除',()=>{
      pendingDelete=row;
      el('deleteText').textContent='确定删除「'+(row.name||'未命名款色')+'」？此操作无法撤销。已入柜的衣物和照片会保留。';
      showDialog('confirmDelete');
    });
    del.className='danger';ops.append(rowButton('编辑',()=>edit(row)),del);
  }
  if(!data.rows.length){
    const cell=list.insertRow().insertCell();cell.colSpan=7;cell.className='empty';
    cell.textContent=data.counts.total?'没有符合条件的款色，请调整筛选条件。':'衣物库暂无款色，点击「新增款色」或从 CSV 批量导入。';
  }
  page=data.page;el('total').textContent='共 '+data.total+' 个款色';el('pages').textContent=page+' / '+data.pages;
  el('prev').disabled=page<=1;el('next').disabled=page>=data.pages;
  const counts=[data.counts.total,data.counts.published,data.counts.total-data.counts.published];
  document.querySelectorAll('#tabs button').forEach((btn,i)=>{btn.querySelector('span').textContent=counts[i];btn.setAttribute('aria-pressed',String(btn.dataset.filter===filter));});
}
async function fetchPage(){
  const n=++requestNumber;
  const params=new URLSearchParams({page,size:el('size').value,q:el('query').value,status:filter,category:el('categoryFilter').value});
  const data=await request('/products?'+params);
  if(n===requestNumber)renderList(data);
}
function refreshTable(reset=false){if(reset)page=1;fetchPage().catch(err=>status(err.message));}
function edit(row={}){
  showDialog('editor');el('editorTitle').textContent=row.id?'编辑款色':'新增款色';
  current=row;el('file').value='';if(previewUrl){URL.revokeObjectURL(previewUrl);previewUrl='';}
  el('preview').hidden=!row.hasPhoto;if(row.hasPhoto)el('preview').src=base+'/products/'+row.id+'/photo?v='+row.version;
  el('revision').textContent=row.updated?'更新于 '+new Date(row.updated).toLocaleString():'新增款色';
  setOptions(fields.category,Object.keys(library.categories));
  for(const key of Object.keys(fields)){if(key==='subcategory')updateSubs();fields[key].value=row[key]||'';}
  el('seasons').querySelectorAll('input').forEach(c=>c.checked=(row.seasons||[]).includes(c.value));
  el('channels').replaceChildren();(row.channels||[]).forEach(addChannel);
  el('publish').textContent=row.published?'下架':'保存并发布';
}
async function load(){
  library=await request('/options');
  const previous=el('categoryFilter').value;
  el('categoryFilter').replaceChildren(new Option('全部分类',''),...Object.keys(library.categories).map(k=>new Option(k,k)));
  if(Object.hasOwn(library.categories,previous))el('categoryFilter').value=previous;
  el('taxonomy').value=Object.entries(library.categories).map(([k,v])=>k+'：'+v.join('、')).join('\n');
  if(!el('seasons').querySelector('input'))for(const s of library.seasons){const c=control(el('seasons'),s);c.type='checkbox';c.value=s;}
  await fetchPage();
}
async function images(file){
  if(!file)return {};
  const url=URL.createObjectURL(file);
  try{const img=new Image();img.src=url;await img.decode();
    function jpeg(max){const scale=Math.min(1,max/Math.max(img.width,img.height)),c=document.createElement('canvas');
      c.width=Math.max(1,Math.round(img.width*scale));c.height=Math.max(1,Math.round(img.height*scale));
      const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);return c.toDataURL('image/jpeg',0.88);}
    return {photo:jpeg(1800),thumb:jpeg(400)};
  }finally{URL.revokeObjectURL(url);}
}
async function save(toggle){
  const data=Object.fromEntries(Object.entries(fields).map(([key,c])=>[key,c.value]));
  data.channels=Array.from(el('channels').children,box=>Object.fromEntries(Array.from(box.querySelectorAll('[data-key]'),c=>[c.dataset.key,c.type==='checkbox'?c.checked:c.value])));
  data.seasons=Array.from(el('seasons').querySelectorAll(':checked'),c=>c.value);
  const id=current.id;Object.assign(data,{version:current.version,published:toggle?!current.published:!!current.published},await images(el('file').files[0]));
  await request('/products'+(id?'/'+id:''),id?'PUT':'POST',data);el('editor').close();status('款色已保存');await fetchPage();
}
el('file').onchange=()=>{const file=el('file').files[0];if(!file)return;if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl=URL.createObjectURL(file);el('preview').hidden=false;el('preview').src=previewUrl;};
el('save').onclick=handle(()=>save(false));el('publish').onclick=handle(()=>save(true));
el('newBtn').onclick=()=>{if(library)edit();};el('channel').onclick=()=>addChannel();
let searchTimer;
el('query').oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>refreshTable(true),180);};
el('categoryFilter').onchange=el('size').onchange=()=>refreshTable(true);
el('tabs').onclick=e=>{const button=e.target.closest('button');if(button){filter=button.dataset.filter;refreshTable(true);}};
el('prev').onclick=()=>{page--;refreshTable();};el('next').onclick=()=>{page++;refreshTable();};
el('reload').onclick=handle(load);
el('categoriesBtn').onclick=()=>showDialog('categoriesBox');el('importBtn').onclick=()=>showDialog('importBox');
el('deleteBtn').onclick=handle(async()=>{
  await request('/products/'+pendingDelete.id,'DELETE',{version:pendingDelete.version});
  el('confirmDelete').close();status('款色已删除');await fetchPage();
});
el('saveCats').onclick=handle(async()=>{
  const groups=Object.create(null);
  for(const line of el('taxonomy').value.split(/\r?\n/).filter(l=>l.trim())){
    const match=line.match(/^([^:：]+)[:：](.*)$/);if(!match||Object.hasOwn(groups,match[1].trim()))throw Error('分类行格式错误或大类重复');
    groups[match[1].trim()]=match[2].split(/[、,，]/).map(s=>s.trim()).filter(Boolean);
  }
  await request('/categories','PUT',groups);el('categoriesBox').close();await load();status('分类已保存');
});
const headers=[...Object.values(labels),'季节','图片文件名','店铺','商品链接','参考价'];
el('template').onclick=()=>{
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+headers.join(',')+'\r\n'],{type:'text/csv;charset=utf-8'}));a.download='衣物库模板.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),500);
};
function parseCsv(text){
  const rows=[];let row=[],cell='',quoted=false;
  for(let i=0;i<text.length;i++){const ch=text[i];
    if(ch==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}
    else if(!quoted&&(ch===','||ch==='\n')){row.push(cell.trim());cell='';if(ch==='\n'){rows.push(row);row=[];}}
    else cell+=ch;
  }
  if(quoted)throw Error('表格引号不完整');row.push(cell.trim());rows.push(row);return rows.filter(r=>r.some(Boolean));
}
el('importer').onclick=handle(async()=>{
  const file=el('csv').files[0];if(!file)throw Error('请选择 CSV 表格');
  const [head,...rows]=parseCsv((await file.text()).replace(/^\ufeff/,''));
  if(!headers.every(h=>head?.includes(h)))throw Error('请使用衣物库 CSV 模板');
  const files=new Map(Array.from(el('files').files,f=>[f.name,f]));let count=0;const errors=[];
  for(const [i,row] of rows.entries())try{
    const get=key=>row[head.indexOf(key)]||'',data=Object.fromEntries(Object.entries(labels).map(([k,v])=>[k,get(v)]));
    if(!data.source||!data.sku||!data.shade)throw Error('请填写来源、款号、色号');
    data.seasons=get('季节').split(/[、，|]/).filter(Boolean);
    const name=get('图片文件名');if(name&&!files.has(name))throw Error('找不到图片 '+name);
    if(get('店铺')||get('商品链接'))data.channels=[{name:get('店铺'),url:get('商品链接'),price:get('参考价')}];
    await request('/import','POST',{...data,...await images(files.get(name))});count++;
  }catch(err){errors.push('第 '+(i+2)+' 行：'+err.message);}
  await load();status('已导入 '+count+' 行。'+errors.join('\n'));
});
load().catch(e=>status(e.message));
