"""Resumable MUSINSA public SNAP downloader. Run again to resume; create images/musinsa/STOP to pause."""
import concurrent.futures, hashlib, html, io, json, os, shutil, time, urllib.error, urllib.parse, urllib.request
from datetime import datetime, timezone
from pathlib import Path
import msvcrt
import argparse, threading, requests, traceback, ssl, http.client
from musinsa_storage import storage_lock, deleted_ids, image_id
from PIL import Image

HTTP_LOCAL=threading.local()
RATE_LOCK=threading.Lock()
RATE_UNTIL=0

class DownloadPaused(Exception): pass

def fetch_page(url,on_wait):
    """Keep the cursor on transient network failures; never bypass TLS validation."""
    outage=0
    while True:
        if (ROOT/'STOP').exists():raise DownloadPaused()
        try:return fetch(url,'api')
        except PermissionError:raise
        except (urllib.error.URLError,requests.RequestException,OSError,http.client.HTTPException) as exc:
            if isinstance(exc,urllib.error.HTTPError) and exc.code!=429 and exc.code<500:raise
            if isinstance(exc,requests.HTTPError) and exc.response is not None and exc.response.status_code!=429 and exc.response.status_code<500:raise
            if isinstance(exc,ssl.SSLCertVerificationError) or isinstance(getattr(exc,'reason',None),ssl.SSLCertVerificationError):raise
            outage+=1;delay=min(300,30*2**min(outage-1,4))
            on_wait(str(exc),outage,delay)
            for _ in range(delay):
                if (ROOT/'STOP').exists():raise DownloadPaused()
                time.sleep(1)

def session():
    if not hasattr(HTTP_LOCAL,'session'):
        HTTP_LOCAL.session=requests.Session()
    return HTTP_LOCAL.session

ROOT = Path(__file__).resolve().parents[1] / 'images' / 'musinsa'
START = 'https://content.musinsa.com/api2/content/snap/ui/v2/modules/discovery/sections?formatTypes=POST&bodyHeightRange=&bodyWeightRange=&brands=&contentTypes=CODISHOP_SNAP&genders=ALL&goodsCategories=&seasonLabels=&sort=POPULAR&styleLabels=&tpoLabels=&page=1&size=36'
ROOT.mkdir(parents=True, exist_ok=True)
GALLERY_HELP='''<script>if(location.protocol==='file:'){const a=document.createElement('a');a.textContent='打开可删除图片的本地图库';a.href='http://127.0.0.1:8766/pages/'+location.pathname.split('/').pop();a.style='display:block;padding:18px;background:#fff2c6;position:sticky;top:0;font:18px system-ui';document.body.prepend(a)}</script>'''
def now(): return datetime.now(timezone.utc).isoformat()
def atomic(path, value):
    tmp = path.with_suffix(path.suffix + '.tmp')
    tmp.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding='utf-8')
    os.replace(tmp, path)
def append(path, value):
    with path.open('a', encoding='utf-8') as f:
        f.write(json.dumps(value, ensure_ascii=False) + '\n'); f.flush()
def fetch(url, kind):
    global RATE_UNTIL
    host = urllib.parse.urlparse(url).hostname
    allowed = {'content.musinsa.com'} if kind == 'api' else {'image.msscdn.net'}
    if host not in allowed: raise ValueError(f'Unexpected host: {host}')
    for attempt in range(5):
        try:
            delay=RATE_UNTIL-time.monotonic()
            if delay>0: time.sleep(delay)
            if kind=='api':
                # Preserve the API transport that worked before connection pooling.
                req=urllib.request.Request(url,headers={'User-Agent':'Mozilla/5.0','Accept':'application/json'})
                with urllib.request.urlopen(req,timeout=30) as response:return response.read()
            with session().get(url,headers={'User-Agent':'Mozilla/5.0','Accept':'application/json' if kind=='api' else 'image/*'},timeout=(10,30)) as r:
                if r.status_code in (401,403):raise PermissionError(f'HTTP {r.status_code}: {url}')
                if r.status_code==429:
                    try:delay=min(120,max(10,int(r.headers.get('Retry-After','20'))))
                    except ValueError:delay=20
                    with RATE_LOCK:RATE_UNTIL=max(RATE_UNTIL,time.monotonic()+delay)
                r.raise_for_status();return r.content
        except PermissionError:raise
        except urllib.error.HTTPError as e:
            if e.code in (401,403):raise PermissionError(f'HTTP {e.code}: {url}') from e
            if e.code==404 or attempt==4:raise
            time.sleep(20 if e.code==429 else 2**(attempt+1))
        except requests.HTTPError as e:
            if e.response.status_code==404 or attempt==4:raise
            time.sleep(2**(attempt+1))
        except (requests.RequestException, OSError, TimeoutError,http.client.HTTPException):
            if attempt == 4: raise
            time.sleep(2 ** (attempt + 1))

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--workers',type=int,default=12);args=parser.parse_args()
    if not 1<=args.workers<=32:parser.error('--workers must be between 1 and 32')
    lock = (ROOT/'download.lock').open('a+b'); lock.seek(0)
    if lock.read(1) == b'': lock.write(b'0'); lock.flush()
    lock.seek(0)
    try: msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
    except OSError: raise SystemExit('Another downloader is running.')
    manifest = ROOT/'downloads.jsonl'; state_path = ROOT/'crawl-state.json'
    state = json.loads(state_path.read_text('utf-8')) if state_path.exists() else {'next_url':START,'pages_completed':0,'started_at':now()}
    records = {}
    if manifest.exists():
        for line in manifest.read_text('utf-8').splitlines():
            try:
                r=json.loads(line)
                if (ROOT/r['filename']).exists(): records[r['key']]=r
            except (ValueError, KeyError): pass
    hashes = {r['sha256']:r['filename'] for r in records.values()}
    failures = {}
    failure_path = ROOT/'failed-images.json'
    if failure_path.exists(): failures=json.loads(failure_path.read_text('utf-8'))
    state.update(status='running',pid=os.getpid(),last_error=None,workers=args.workers)
    def save():
        deleted=deleted_ids(ROOT)
        for key in list(records):
            if image_id(key) in deleted: records.pop(key,None)
        for key in list(failures):
            if image_id(key) in deleted: failures.pop(key,None)
        hashes.clear();hashes.update({r['sha256']:r['filename'] for r in records.values()})
        state.update(updated_at=now(),downloaded_images=len(hashes),record_count=len(records),failed_images=len(failures),bytes=sum(r['bytes'] for r in {r['filename']:r for r in records.values()}.values()))
        atomic(state_path,state); atomic(failure_path,failures)
    def waiting(error,attempt,delay):
        state.update(status='waiting_network',last_error=error,network_retry=attempt,retry_delay_seconds=delay)
        save();print(f'{now()} network interrupted; cursor preserved; retry in {delay}s: {error}',flush=True)
    def download(item):
        key=item['key']
        if image_id(key) in deleted_ids(ROOT):return None,False
        page_dir=ROOT/f'page-{item["page"]:05}'
        page_dir.mkdir(exist_ok=True)
        if key in records:
            prior=records[key]
            local=page_dir/Path(prior['filename']).name
            with storage_lock(ROOT):
                if image_id(key) in deleted_ids(ROOT):return None,False
                if not local.exists(): shutil.copy2(ROOT/prior['filename'],local)
            return prior,False
        data=fetch(item['image_url'],'image')
        with Image.open(io.BytesIO(data)) as im:
            width,height=im.size; fmt=im.format; im.verify()
        if min(width,height)<100: raise ValueError('Unexpected tiny image')
        ext={'JPEG':'.jpg','PNG':'.png','WEBP':'.webp'}.get(fmt)
        if not ext: raise ValueError(f'Unexpected image format {fmt}')
        digest=hashlib.sha256(data).hexdigest()
        filename=f'page-{item["page"]:05}/musinsa-'+hashlib.sha256(key.encode()).hexdigest()[:24]+ext
        dest=ROOT/filename
        with storage_lock(ROOT):
            if image_id(key) in deleted_ids(ROOT):return None,False
            if not dest.exists():
                tmp=dest.with_suffix(ext+'.part'); tmp.write_bytes(data); os.replace(tmp,dest)
        return dict(item,filename=filename,width=width,height=height,bytes=len(data),sha256=digest,downloaded_at=now()),True
    def batch(items):
        with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as pool:
            futures={pool.submit(download,i):i for i in items}
            for future in concurrent.futures.as_completed(futures):
                item=futures[future]
                try:
                    result,isnew=future.result()
                    if result is None:
                        failures.pop(item['key'],None);continue
                    if isnew:
                        records[result['key']]=result; hashes[result['sha256']]=result['filename']; append(manifest,result)
                        if len(records) % 10 == 0: save()
                    failures.pop(item['key'],None)
                except PermissionError: raise
                except Exception as e: failures[item['key']]=dict(item,error=str(e))
        save()
    (ROOT/'index.html').write_text('<!doctype html><meta charset="utf-8"><title>MUSINSA 下载</title><h1>MUSINSA 穿搭下载</h1><p><a href="crawl-state.json">实时进度</a> · <a href="pages/gallery-00001.html">从第 1 页浏览</a></p><p>图片来源及原帖链接记录在 downloads.jsonl。下载不代表获得公开展示或商业使用授权。</p>',encoding='utf-8')
    (ROOT/'pages').mkdir(exist_ok=True)
    save()
    try:
        while state.get('next_url'):
            if (ROOT/'STOP').exists(): state['status']='paused'; break
            if shutil.disk_usage(ROOT).free < 2*1024**3: raise RuntimeError('Less than 2 GB disk space remains')
            url=state['next_url']; page=int(urllib.parse.parse_qs(urllib.parse.urlparse(url).query).get('page',['1'])[0])
            state['current_page']=page; save()
            doc=json.loads(fetch_page(url,waiting)); modules=doc.get('data',{}).get('list')
            state.update(status='running',last_error=None,network_retry=0,retry_delay_seconds=0)
            if not isinstance(modules,list): raise ValueError('Unexpected API structure')
            items=[]; next_url=None
            for module in modules:
                next_url=module.get('links',{}).get('next') or next_url
                for content in module.get('contents',[]):
                    if content.get('type')!='SNAP': continue
                    media=[m for m in content.get('medias',[]) if m.get('type')=='IMAGE'] or [{'path':content.get('thumbnailUrl'),'id':'thumbnail'}]
                    for m in media:
                        if not m.get('path'): continue
                        key=str(content['id'])+'-'+str(m.get('id') or hashlib.sha256(m['path'].encode()).hexdigest()[:16])
                        items.append({'key':key,'snap_id':str(content['id']),'media_id':m.get('id'),'image_url':m['path'],'source_url':content.get('linkUrl'),'page':page})
            # A repeated page is persisted and stops the crawl rather than spinning indefinitely.
            signature=hashlib.sha256('|'.join(i['key'] for i in items).encode()).hexdigest()
            if signature == state.get('last_page_signature') and items: raise RuntimeError('API returned the same page twice')
            page_dir=ROOT/f'page-{page:05}'
            page_dir.mkdir(exist_ok=True)
            atomic(page_dir/'downloads.json',{'page':page,'request_url':url,'next_url':next_url,'updated_at':now(),'status':'downloading','images':items})
            batch(items)
            page_records=[]
            deleted=deleted_ids(ROOT)
            for item in items:
                if image_id(item['key']) in deleted:
                    page_records.append(dict(item,status='deleted'));continue
                r=records.get(item['key'])
                page_records.append(dict(item, **({'filename':Path(r['filename']).name,'width':r['width'],'height':r['height'],'bytes':r['bytes'],'sha256':r['sha256'],'status':'downloaded'} if r else {'status':'failed','error':failures.get(item['key'],{}).get('error')})))
            atomic(page_dir/'downloads.json',{'page':page,'request_url':url,'next_url':next_url,'updated_at':now(),'images':page_records})
            cards=[]
            for item in items:
                r=records.get(item['key'])
                if r: cards.append(f'<article><a href="{html.escape(r["source_url"] or "#")}"><img loading="lazy" src="../page-{page:05}/{Path(r["filename"]).name}"></a><p>{r["snap_id"]}</p></article>')
            nav=f'<a href="gallery-{page+1:05}.html">下一页</a>' if next_url else '末页'
            if page>1: nav=f'<a href="gallery-{page-1:05}.html">上一页</a> · '+nav
            (ROOT/'pages'/f'gallery-{page:05}.html').write_text('<!doctype html><meta charset="utf-8"><style>body{font:15px system-ui;background:#f6f3ee;padding:24px}main{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:16px}img{width:100%;height:330px;object-fit:contain}article{background:white;padding:10px}</style><h1>MUSINSA 第 '+str(page)+' 页</h1>'+nav+'<main>'+''.join(cards)+'</main>'+nav,encoding='utf-8')
            with (ROOT/'pages'/f'gallery-{page:05}.html').open('a',encoding='utf-8') as f:f.write(GALLERY_HELP)
            append(ROOT/'pages.jsonl',{'page':page,'url':url,'next_url':next_url,'items':len(items),'completed_at':now()})
            if next_url == url: raise RuntimeError('Next URL repeats current URL')
            state.update(next_url=next_url,pages_completed=state['pages_completed']+1,last_page_signature=signature)
            save(); print(f'{now()} page={page} images={len(hashes)} failures={len(failures)}',flush=True)
            time.sleep(2)
        if state['status']=='running':
            if failures: batch(list(failures.values()))
            state['status']='complete_with_errors' if failures else 'complete'
    except DownloadPaused:
        state.update(status='paused',last_error=None)
    except Exception as e:
        state.update(status='stopped_error',last_error=str(e));traceback.print_exc();print(str(e),flush=True)
    finally:
        save();lock.close()

if __name__=='__main__': main()
