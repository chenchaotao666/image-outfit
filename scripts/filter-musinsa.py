"""Offline MediaPipe pose screening. Run with --apply to quarantine rejected photos."""
import argparse, json, os, re, time
from pathlib import Path
from concurrent.futures import ProcessPoolExecutor
from collections import Counter
from musinsa_storage import storage_lock, deleted_ids

PROJECT = Path(__file__).resolve().parents[1]
ROOT = PROJECT/'images/musinsa'
ARCHIVE = ROOT/'.pose-filter'
MODEL = PROJECT/'.video-tools/pose.task'
PHOTO = re.compile(r'musinsa-[a-f0-9]{24}(?:-no-logo(?:-v\d+)?)?\.(jpg|png|webp)')

def setup():
    global detector, mp, cv2
    import mediapipe as mp, cv2
    cv2.setNumThreads(1)
    vision = mp.tasks.vision
    detector = vision.PoseLandmarker.create_from_options(vision.PoseLandmarkerOptions(
        base_options=mp.tasks.BaseOptions(model_asset_path=str(MODEL)),
        min_pose_detection_confidence=.4, min_pose_presence_confidence=.45))

def classify(p):
    def visible(i):
        a=p[i]
        return .01<a.x<.99 and .005<a.y<.995 and a.visibility>.45 and a.presence>.5
    def y(i): return (p[i].y+p[i+1].y)/2
    if not all(map(visible,[11,12,23,24])): return 'torso'
    if not any(map(visible,[25,26])) or y(25)>.86 or y(27)>1.10: return 'crop'
    trunk=y(23)-y(11)
    thigh=y(25)-y(23)
    if trunk<.14 or thigh<trunk*.50: return 'bent'
    if abs(p[23].x+p[24].x-p[11].x-p[12].x)>trunk*1.5: return 'lean'
    if all(visible(i) for i in (27,28)) and y(27)-y(25)<trunk*.32: return 'crouch'
    return 'keep'

def inspect(file):
    st=file.stat()
    frame=cv2.imread(str(file),cv2.IMREAD_REDUCED_COLOR_2)
    if frame is None: return [file.name,st.st_size,st.st_mtime_ns,'unreadable']
    result=detector.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=cv2.cvtColor(frame,cv2.COLOR_BGR2RGB)))
    label=classify(result.pose_landmarks[0]) if result.pose_landmarks else 'unclear'
    return [file.name,st.st_size,st.st_mtime_ns,label]

def write(file,data):
    tmp=file.with_suffix('.tmp')
    tmp.write_text(json.dumps(data,ensure_ascii=False),encoding='utf8')
    os.replace(tmp,file)

def analyze(folder):
    report=ARCHIVE/(folder.name+'.v2.json')
    rows={r[0]:r for r in json.loads(report.read_text('utf8'))} if report.exists() else {}
    for file in sorted(folder.iterdir()):
        if not PHOTO.fullmatch(file.name): continue
        st=file.stat()
        if file.name not in rows or rows[file.name][1:3]!=[st.st_size,st.st_mtime_ns]:
            rows[file.name]=inspect(file)
    write(report,list(rows.values()))
    return folder.name,Counter(r[3] for r in rows.values())

def transfer(pages,restore):
    moved=0
    with storage_lock(ROOT):
        deleted=deleted_ids(ROOT)
        restored=set()
        try:
            for page in pages:
                report=ARCHIVE/(page+'.v2.json')
                if not report.exists(): continue
                backup=ARCHIVE/page
                backup.mkdir(exist_ok=True)
                if backup.resolve().parent!=ARCHIVE or (ROOT/page).resolve().parent!=ROOT:
                    raise ValueError('Unexpected page location')
                for name,size,mtime,label in json.loads(report.read_text('utf8')):
                    if label=='keep' or not PHOTO.fullmatch(name): continue
                    src,dst=ROOT/page/name,backup/name
                    if restore: src,dst=dst,src
                    ident=src.stem[8:]
                    if not src.exists() or dst.exists() or src.is_symlink(): continue
                    st=src.stat()
                    if (st.st_size,st.st_mtime_ns)!=(size,mtime): continue
                    if ident in deleted and deleted[ident].get('source')!='pose-filter': continue
                    if restore and ident not in deleted: continue
                    src.rename(dst)
                    if restore: restored.add(ident)
                    else: deleted[ident]=dict(filename=name,deleted_at=time.time(),source='pose-filter')
                    moved+=1
        finally:
            for ident in restored: deleted.pop(ident)
            if moved: write(ROOT/'deleted-images.json',deleted)
    return moved

if __name__=='__main__':
    ARCHIVE.mkdir(exist_ok=True)
    ap=argparse.ArgumentParser()
    ap.add_argument('--end',type=int,default=99999)
    ap.add_argument('--jobs',type=int,default=5)
    mode=ap.add_mutually_exclusive_group()
    mode.add_argument('--apply',action='store_true')
    mode.add_argument('--restore',action='store_true')
    args=ap.parse_args()
    pages=sorted(d for d in ROOT.glob('page-*') if re.fullmatch(r'page-\d{5}',d.name) and int(d.name[5:])<=args.end)
    if args.restore:
        print('restored',transfer([d.name for d in pages],True))
        raise SystemExit
    total=Counter()
    pending=[]
    moved=0
    start=time.time()
    with ProcessPoolExecutor(args.jobs,initializer=setup) as pool:
        for page,counts in pool.map(analyze,pages):
            total.update(counts)
            pending.append(page)
            if args.apply and (len(pending)>=20 or page==pages[-1].name):
                moved+=transfer(pending,False)
                pending.clear()
            print(page,round(time.time()-start,1),total.total(),dict(total),'moved',moved,flush=True)
