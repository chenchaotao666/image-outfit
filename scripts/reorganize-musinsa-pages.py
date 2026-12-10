"""One-time safe reorganization; run only while the downloader is stopped."""
import json, os, re, shutil
from collections import defaultdict
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]/'images'/'musinsa'
manifest=ROOT/'downloads.jsonl'
rows=[]
for line in manifest.read_text('utf-8').splitlines():
    try: rows.append(json.loads(line))
    except ValueError: pass
shutil.copy2(manifest,ROOT/'downloads.before-page-folders.jsonl')
groups=defaultdict(list)
for row in rows:
    src=(ROOT/row['filename']).resolve()
    folder=ROOT/f'page-{row["page"]:05}'
    folder.mkdir(exist_ok=True)
    dest=(folder/src.name).resolve()
    if not src.is_relative_to(ROOT.resolve()) or not dest.is_relative_to(ROOT.resolve()): raise ValueError('Unsafe path')
    if src != dest and src.exists():
        if dest.exists(): raise ValueError(f'Destination exists: {dest}')
        src.rename(dest)
    row['filename']=dest.relative_to(ROOT).as_posix()
    groups[row['page']].append(dict(row,filename=dest.name,status='downloaded'))
temp=manifest.with_suffix('.jsonl.tmp')
temp.write_text(''.join(json.dumps(r,ensure_ascii=False)+'\n' for r in rows),encoding='utf-8')
os.replace(temp,manifest)
for page,items in groups.items():
    (ROOT/f'page-{page:05}'/'downloads.json').write_text(json.dumps({'page':page,'images':items},ensure_ascii=False,indent=2),encoding='utf-8')
    gallery=ROOT/f'gallery-{page:05}.html'
    if gallery.exists():
        txt=gallery.read_text('utf-8')
        txt=re.sub(r'src="(musinsa-[^"]+)"',lambda m:f'src="page-{page:05}/{m[1]}"',txt)
        gallery.write_text(txt,encoding='utf-8')
# Retain any completely written but unrecorded file in an explicit recovery folder.
for orphan in ROOT.glob('musinsa-*.jpg'):
    recovery=ROOT/'recovered-unindexed'; recovery.mkdir(exist_ok=True)
    dest=recovery/orphan.name
    if not dest.exists(): orphan.rename(dest)
statepath=ROOT/'crawl-state.json'
state=json.loads(statepath.read_text('utf-8'))
shutil.copy2(statepath,ROOT/'crawl-state.before-restart.json')
from importlib.util import spec_from_file_location,module_from_spec
spec=spec_from_file_location('downloader',Path(__file__).with_name('download-musinsa-all.py'))
mod=module_from_spec(spec);spec.loader.exec_module(mod)
state.update(next_url=mod.START,pages_completed=0,current_page=1,status='paused',last_page_signature=None,last_error=None)
mod.atomic(statepath,state)
print(json.dumps({'organized_images':len(rows),'pages':{p:len(v) for p,v in groups.items()}},ensure_ascii=False))
