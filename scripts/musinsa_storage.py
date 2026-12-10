"""Shared cross-process lock and deletion tombstones for downloader and gallery."""
import contextlib, hashlib, json, msvcrt, os, threading, time
from pathlib import Path
THREAD_LOCK = threading.RLock()

def image_id(key): return hashlib.sha256(key.encode()).hexdigest()[:24]

@contextlib.contextmanager
def storage_lock(root):
    root=Path(root); root.mkdir(parents=True,exist_ok=True)
    with THREAD_LOCK:
        with (root/'storage.lock').open('a+b') as f:
            # Windows byte-range locks also deny reads by other processes.
            # Check the length without reading the byte before acquiring it.
            f.seek(0,os.SEEK_END)
            if f.tell()==0: f.write(b'0'); f.flush()
            while True:
                try:
                    f.seek(0); msvcrt.locking(f.fileno(),msvcrt.LK_NBLCK,1); break
                except OSError: time.sleep(.05)
            try: yield
            finally: f.seek(0); msvcrt.locking(f.fileno(),msvcrt.LK_UNLCK,1)

def deleted_ids(root):
    p=Path(root)/'deleted-images.json'
    return json.loads(p.read_text('utf-8')) if p.exists() else {}

def delete_image(root, relative):
    import re
    root=Path(root).resolve()
    if not re.fullmatch(r'page-\d{5}/musinsa-[a-f0-9]{24}\.(jpg|png|webp)',relative):
        raise ValueError('Invalid image path')
    target=(root/relative).resolve()
    if not target.is_relative_to(root): raise ValueError('Path outside gallery')
    ident=target.stem.removeprefix('musinsa-')
    with storage_lock(root):
        deleted=deleted_ids(root)
        copies=[p for p in root.glob('page-*/'+target.name) if p.is_file()]
        if not copies and ident not in deleted: raise FileNotFoundError(relative)
        deleted[ident]={'deleted_at':time.time(),'filename':target.name}
        tmp=root/'deleted-images.json.tmp'
        tmp.write_text(json.dumps(deleted,indent=2),encoding='utf-8')
        os.replace(tmp,root/'deleted-images.json')
        for p in copies:
            if not p.resolve().is_relative_to(root): raise ValueError('Unsafe linked path')
            p.unlink()
    return {'deleted':relative,'removed_copies':len(copies)}
