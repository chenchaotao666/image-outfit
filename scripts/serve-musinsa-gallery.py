"""Local-only MUSINSA image gallery with authenticated same-origin deletion."""
import argparse, html, json, re, secrets
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse, parse_qs
from musinsa_storage import delete_image, deleted_ids

UI='''<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>MUSINSA 穿搭图库</title>
<style>body{font:15px system-ui;margin:0;background:#f3f1ec;color:#262a30}header{position:sticky;top:0;background:#fff;padding:18px 30px;box-shadow:0 1px 5px #ccc;z-index:2}h1{font-size:22px;margin:0 0 12px}button,a{cursor:pointer}button{padding:9px 16px;border:1px solid #ccc;border-radius:7px;background:white}button.delete{color:#ae2534}main{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:18px;padding:24px}article{background:white;border-radius:10px;padding:12px}img{width:100%;height:330px;object-fit:contain}footer{display:flex;justify-content:space-between;align-items:center;margin-top:8px}#message{margin-left:20px;color:#666}input[type=number]{width:65px;padding:8px}article.selected{outline:3px solid #337565}label.select{display:flex;align-items:center;gap:8px;padding:8px 0;cursor:pointer}input[type=checkbox]{width:20px;height:20px}button:disabled{opacity:.45;cursor:default}.batch{margin-top:12px;display:flex;align-items:center;gap:10px;flex-wrap:wrap}</style>
<header><h1>MUSINSA 穿搭图库 · 第 <span id="page"></span> 页</h1><button id="prev">上一页</button> <input id="jump" type="number" min="1"> <button id="go">跳转</button> <button id="next">下一页</button> <span id="count"></span><span id="message"></span><div class="batch"><button id="select-all">全选本页</button><button id="clear-selection">取消选择</button><span id="selected-count">已选 0 张</span><button class="delete" id="delete-selected" disabled>删除选中图片</button></div></header><main id="grid"></main>
<script>
const token=__TOKEN__;const page=Number(location.pathname.match(/gallery-(\\d+)/)?.[1]||1);document.querySelector('#page').textContent=page;document.querySelector('#jump').value=page;
function navigate(n){if(n>0)location.href='/pages/gallery-'+String(n).padStart(5,'0')+'.html'}
document.querySelector('#prev').onclick=()=>navigate(page-1);document.querySelector('#next').onclick=()=>navigate(page+1);document.querySelector('#go').onclick=()=>navigate(Number(document.querySelector('#jump').value));
const message=document.querySelector('#message');
const cards=new Map(), selected=new Set();let busy=false;
function update(){document.querySelector('#count').textContent=cards.size+' 张';document.querySelector('#selected-count').textContent='已选 '+selected.size+' 张';document.querySelector('#delete-selected').disabled=busy||!selected.size;for(const [filename,card] of cards){card.classList.toggle('selected',selected.has(filename));card.querySelector('input').checked=selected.has(filename);}document.querySelectorAll('button,input').forEach(el=>{if(el.id!=='delete-selected')el.disabled=busy});}
document.querySelector('#select-all').onclick=()=>{cards.forEach((_,filename)=>selected.add(filename));update()};
document.querySelector('#clear-selection').onclick=()=>{selected.clear();update()};
document.querySelector('#delete-selected').onclick=()=>removeImages([...selected]);
async function removeImages(filenames){
 if(busy||!filenames.length)return;
 if(!confirm('确认删除选中的 '+filenames.length+' 张本地图片？同图的其他本地副本也会删除，续传不会重新下载。'))return;
 busy=true;update();message.textContent='正在删除 '+filenames.length+' 张图片…';
 try{
  const r=await fetch('/api/delete-batch',{method:'POST',headers:{'Content-Type':'application/json','X-Gallery-Token':token},body:JSON.stringify({filenames})});
  const result=await r.json();if(!r.ok)throw Error(result.error);
  for(const entry of result.deleted){cards.get(entry.deleted)?.remove();cards.delete(entry.deleted);selected.delete(entry.deleted)}
  message.textContent='已删除 '+result.deleted.length+' 张'+(result.failed.length?'，'+result.failed.length+' 张失败，可重试':'');
  if(result.failed.length)message.title=result.failed.map(x=>x.filename+': '+x.error).join(String.fromCharCode(10));
 }catch(e){message.textContent='删除失败：'+e.message}
 finally{busy=false;update()}
}
async function load(){try{
 const response=await fetch('/api/images?page='+page);const data=await response.json();if(!response.ok)throw Error(data.error);
 for(const item of data.images){
  const card=document.createElement('article');const label=document.createElement('label');label.className='select';
  const checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.setAttribute('aria-label','选择图片 '+item.filename);
  checkbox.onchange=()=>{checkbox.checked?selected.add(item.filename):selected.delete(item.filename);update()};label.append(checkbox,document.createTextNode('选择此图'));
  const img=document.createElement('img');img.src='/'+item.filename+'?v='+encodeURIComponent(item.version);img.loading='lazy';img.alt='穿搭参考';
  const footer=document.createElement('footer');const link=document.createElement('a');link.textContent='原始穿搭';link.href=item.source_url||'#';link.target='_blank';link.rel='noopener';
  const btn=document.createElement('button');btn.className='delete';btn.textContent='删除图片';btn.onclick=()=>removeImages([item.filename]);
  footer.append(link,btn);card.append(label,img,footer);cards.set(item.filename,card);document.querySelector('#grid').append(card);
 }
 update();if(!data.images.length)message.textContent='本页暂无图片或已全部删除';
}catch(e){message.textContent=e.message}}load();
</script>'''

class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        if re.fullmatch(r'/page-\d{5}/musinsa-[a-f0-9]{24}\.(jpg|png|webp)',urlparse(self.path).path):
            self.send_header('Cache-Control','no-store')
        super().end_headers()
    def __init__(self,*args,root,token,**kwargs):
        self.root=Path(root).resolve();self.token=token
        super().__init__(*args,directory=str(root),**kwargs)
    def valid_host(self): return self.headers.get('Host')==f'127.0.0.1:{self.server.server_port}'
    def json_response(self,value,status=200):
        payload=json.dumps(value,ensure_ascii=False).encode();self.send_response(status);self.send_header('Content-Type','application/json; charset=utf-8');self.send_header('Cache-Control','no-store');self.send_header('Content-Length',str(len(payload)));self.end_headers();self.wfile.write(payload)
    def do_GET(self):
        if not self.valid_host(): return self.json_response({'error':'Invalid host'},403)
        url=urlparse(self.path)
        if url.path=='/api/images':
            try:
                page=int(parse_qs(url.query).get('page',['1'])[0])
                if not 1<=page<=99999: raise ValueError('Invalid page')
                folder=self.root/f'page-{page:05}'; manifest=folder/'downloads.json';meta={}
                if manifest.exists():
                    for r in json.loads(manifest.read_text('utf-8'))['images']:
                        if r.get('filename'):meta[Path(r['filename']).name]=r
                deleted=deleted_ids(self.root);images=[]
                for p in sorted(folder.glob('musinsa-*')):
                    if p.suffix not in ('.jpg','.png','.webp') or p.stem[7:] in deleted:continue
                    if not p.resolve().is_relative_to(self.root):continue
                    r=meta.get(p.name,{})
                    stat=p.stat()
                    images.append({'filename':p.relative_to(self.root).as_posix(),'source_url':r.get('source_url'),'version':f'{stat.st_mtime_ns}-{stat.st_size}'})
                return self.json_response({'page':page,'images':images})
            except Exception as e:return self.json_response({'error':str(e)},400)
        if url.path in ('/','/index.html') or re.fullmatch(r'/(?:pages/)?gallery-\d{5}\.html',url.path):
            payload=UI.replace('__TOKEN__',json.dumps(self.token)).encode();self.send_response(200);self.send_header('Content-Type','text/html; charset=utf-8');self.send_header('Cache-Control','no-store');self.end_headers();self.wfile.write(payload);return
        if not re.fullmatch(r'/page-\d{5}/musinsa-[a-f0-9]{24}\.(jpg|png|webp)',url.path):return self.json_response({'error':'Not found'},404)
        if not (self.root/url.path.lstrip('/')).resolve().is_relative_to(self.root):return self.json_response({'error':'Forbidden'},403)
        return super().do_GET()
    def do_POST(self):
        origin=f'http://127.0.0.1:{self.server.server_port}'
        if not self.valid_host() or self.headers.get('X-Gallery-Token')!=self.token or self.headers.get('Origin') not in (None,origin):return self.json_response({'error':'Forbidden'},403)
        if self.path not in ('/api/delete','/api/delete-batch'):return self.json_response({'error':'Not found'},404)
        try:
            size=int(self.headers.get('Content-Length','0'))
            if not 0<size<131072:raise ValueError('Invalid request size')
            data=json.loads(self.rfile.read(size))
            if self.path=='/api/delete-batch':
                names=data.get('filenames')
                if not isinstance(names,list) or not 1<=len(names)<=500:raise ValueError('Select between 1 and 500 images')
                for name in names:
                    if not isinstance(name,str) or not re.fullmatch(r'page-\d{5}/musinsa-[a-f0-9]{24}\.(jpg|png|webp)',name):raise ValueError('Invalid image path')
                removed,failed=[],[]
                for name in dict.fromkeys(names):
                    try:removed.append(delete_image(self.root,name))
                    except Exception as e:failed.append({'filename':name,'error':str(e)})
                return self.json_response({'deleted':removed,'failed':failed})
            result=delete_image(self.root,data['filename']);self.json_response(result)
        except FileNotFoundError:return self.json_response({'error':'Image not found'},404)
        except Exception as e:return self.json_response({'error':str(e)},400)

def create_server(root,port=8766):return ThreadingHTTPServer(('127.0.0.1',port),partial(Handler,root=root,token=secrets.token_urlsafe(32)))
if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--port',type=int,default=8766);args=parser.parse_args()
    server=create_server(Path(__file__).resolve().parents[1]/'images'/'musinsa',args.port)
    print(f'Gallery: http://127.0.0.1:{server.server_port}/pages/gallery-00002.html',flush=True);server.serve_forever()
