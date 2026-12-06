'use strict';
const base='/api/admin/outfits';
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

let groups={},colors=[],current,copied;
async function request(path,method='GET',data){
  const res=await fetch(base+path,{method,headers:{'Content-Type':'application/json'},body:data&&JSON.stringify(data)});
  const value=await res.json();if(!res.ok)throw Error(value.error?.message||'请求失败');return value;
}
function handle(fn){return async e=>{const button=e.currentTarget;button.disabled=true;try{await fn();}catch(err){status(err.message);}finally{button.disabled=false;}};}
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

    const img=new Image();img.loading='lazy';img.alt='';img.src=base+'/'+row.id+'/thumb';product.append(img,textElement('strong',row.title));
    const composition=textElement('span',row.slots.map(s=>[s.color,s.subcategory||s.family].filter(Boolean).join('')).join('、')||'待标注');
    composition.className='composition';tr.insertCell().append(composition);
    tr.insertCell().textContent=row.tags||'—';
    const badge=textElement('span',row.published?'已发布':'草稿');badge.className='state'+(row.published?' live':'');tr.insertCell().append(badge);
    const date=new Date(row.updated);
    tr.insertCell().append(textElement('div',row.updated?date.toLocaleDateString('zh-CN'):'—'),textElement('small',row.updated?date.toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'}):''));
    const ops=tr.insertCell();ops.className='row-actions';
    const del=rowButton('删除',()=>{
      pendingDelete=row;
      el('deleteText').textContent='确定删除「'+row.title+'」？此操作无法撤销。删除后，小程序将停止展示这张参考图。';
      showDialog('confirmDelete');
    });
    del.className='danger';ops.append(rowButton('编辑',()=>edit(row)),del);
  }
  if(!data.rows.length){
    const cell=list.insertRow().insertCell();cell.colSpan=6;cell.className='empty';
    cell.textContent=data.counts.total?'没有符合条件的参考图，请调整筛选条件。':'暂无参考图，点击「上传参考图」添加第一批照片。';
  }
  page=data.page;el('total').textContent='共 '+data.total+' 张参考图';el('pages').textContent=page+' / '+data.pages;
  el('prev').disabled=page<=1;el('next').disabled=page>=data.pages;
  const counts=[data.counts.total,data.counts.published,data.counts.total-data.counts.published];
  document.querySelectorAll('#tabs button').forEach((btn,i)=>{btn.querySelector('span').textContent=counts[i];btn.setAttribute('aria-pressed',String(btn.dataset.filter===filter));});
}
async function fetchPage(){
  const n=++requestNumber;
  const params=new URLSearchParams({page,size:el('size').value,q:el('query').value,status:filter,category:el('categoryFilter').value});
  const data=await request('/library/page?'+params);
  if(n!==requestNumber)return;
  if(!Object.keys(groups).length){
    groups=data.groups;colors=data.colors;
    for(const family of Object.keys(groups))el('categoryFilter').add(new Option(family,family));
  }
  renderList(data);
}
function refreshTable(reset=false){if(reset)page=1;fetchPage().catch(err=>status(err.message));}
function select(values,selected){
  const s=document.createElement('select');
  values.forEach(v=>s.add(new Option(v||'不限',v)));s.value=selected||values[0];return s;
}
function slot(value={}){
  const div=document.createElement('div');div.className='slot';
  const family=select(Object.keys(groups),value.family),color=select(['',...colors],value.color);
  let sub=select(['',...groups[family.value]],value.subcategory);
  family.onchange=()=>{const next=select(['',...groups[family.value]]);next.setAttribute('aria-label','款式');sub.replaceWith(next);sub=next;};
  family.setAttribute('aria-label','单品分类');sub.setAttribute('aria-label','款式');color.setAttribute('aria-label','颜色');
  const del=document.createElement('button');del.textContent='移除';del.onclick=()=>div.remove();
  div.append(family,sub,color,del);el('slots').append(div);
}
function slots(){return Array.from(el('slots').children,div=>{
  const [family,subcategory,color]=Array.from(div.querySelectorAll('select'),s=>s.value);
  return {family,subcategory,color};
});}
function edit(row){
  el('matches').textContent='';current=row;showDialog('editor');el('title').value=row.title;el('tags').value=row.tags;
  el('preview').src=base+'/'+row.id+'/photo';el('slots').replaceChildren();row.slots.forEach(slot);
  el('publish').textContent=row.published?'下架':'保存并发布';
}
async function save(toggle){
  const row=current;
  await request('/library/'+row.id,'PUT',{version:row.version,title:el('title').value,tags:el('tags').value,slots:slots(),published:toggle?!row.published:!!row.published});
  el('editor').close();await fetchPage();status('参考图已保存');
}
el('add').onclick=()=>slot();
el('copy').onclick=()=>{copied={slots:slots(),tags:el('tags').value};el('paste').disabled=false;status('标签已复制');};
el('paste').onclick=()=>{if(copied){el('slots').replaceChildren();copied.slots.forEach(slot);el('tags').value=copied.tags;}};
el('save').onclick=handle(()=>save(false));el('publish').onclick=handle(()=>save(true));
el('match').onclick=handle(async()=>{
  const data=await request('/preview','POST',{slots:slots()});
  el('matches').textContent=data.matches.map(m=>m.pieces+' → '+m.photos.join('、')).join('；') || '当前标签未匹配到已发布的照片';
});
function jpeg(img,max){
  const scale=Math.min(1,max/Math.max(img.width,img.height)),c=document.createElement('canvas');
  c.width=Math.max(1,Math.round(img.width*scale));c.height=Math.max(1,Math.round(img.height*scale));
  const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);
  return c.toDataURL('image/jpeg',0.86);
}
el('importBtn').onclick=handle(async()=>{
  const files=Array.from(el('upload').files);let count=0;const errors=[];
  if(!files.length)throw Error('请选择要上传的照片');
  el('upload').disabled=true;
  try{
    for(const file of files){
      const url=URL.createObjectURL(file);
      try{
        const img=new Image();img.src=url;await img.decode();
        await request('/library','POST',{title:file.name.replace(/\.[^.]+$/,''),photo:jpeg(img,1800),thumb:jpeg(img,360)});
        count++;
      }catch(e){errors.push(file.name+' '+e.message);}finally{URL.revokeObjectURL(url);}
    }
    if(count){
      el('uploadBox').close();filter='0';page=1;el('query').value='';el('categoryFilter').value='';
      await fetchPage();
    }
    status('已导入 '+count+' 张草稿。'+errors.join('；'));
  }finally{el('upload').value='';el('upload').disabled=false;}
});
let searchTimer;
el('query').oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>refreshTable(true),180);};
el('categoryFilter').onchange=el('size').onchange=()=>refreshTable(true);
el('tabs').onclick=e=>{const button=e.target.closest('button');if(button){filter=button.dataset.filter;refreshTable(true);}};
el('prev').onclick=()=>{page--;refreshTable();};el('next').onclick=()=>{page++;refreshTable();};
el('reload').onclick=handle(fetchPage);

el('newBtn').onclick=()=>showDialog('uploadBox');
el('deleteBtn').onclick=handle(async()=>{
  await request('/library/'+pendingDelete.id,'DELETE',{version:pendingDelete.version});
  el('confirmDelete').close();status('参考图已删除');await fetchPage();
});
refreshTable();
