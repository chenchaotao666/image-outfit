"""Remove the fixed MUSINSA overlay locally; preview by default, --apply overwrites.

Install: python -m pip install -r scripts/requirements-logo.txt
Run: python scripts/remove-musinsa-logo.py images/no-logo/page-00001 --apply
Setup model first: python scripts/setup-logo-model.py (see remove-musinsa-logo.md).
Original bytes and a resumable report are kept in DIRECTORY/.logo-backup/.
Supports scaled lower-right and upper-right MUSINSA layouts. Clothing logos are untouched.
"""
import argparse
import hashlib
import json
import os
import time
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

VERSION = 5
ASSETS = Path(__file__).resolve().parent / 'assets'


def page_lock(root):
    """OS lock released automatically after a crash; protect report/backup writes."""
    handle = (root / '.logo-process.lock').open('a+b')
    if handle.tell() == 0:
        handle.write(b'0')
        handle.flush()
    handle.seek(0)
    try:
        if os.name == 'nt':
            import msvcrt
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        handle.close()
        raise ValueError(f'Another process is already working on {root}')
    return handle


def digest(data):
    return hashlib.sha256(data).hexdigest()


def atomic_write(path, data):
    temp = path.with_name(path.name + '.tmp')
    try:
        temp.write_bytes(data)
        for attempt in range(10):
            try:
                os.replace(temp, path)
                break
            except PermissionError:
                if attempt == 9:
                    raise
                time.sleep(0.2)
    finally:
        temp.unlink(missing_ok=True)


def smooth_background(image, mask, bounds):
    """Use a fitted color surface only when surrounding pixels are actually smooth."""
    x0, y0, x1, y1 = bounds
    patch = image[y0:y1, x0:x1]
    mask_view = mask[y0:y1, x0:x1]
    local_mask = mask_view > 0
    yy, xx = np.mgrid[-1:1:complex(patch.shape[0]), -1:1:complex(patch.shape[1])]
    features = np.stack([np.ones_like(xx), xx, yy, xx*yy, xx*xx, yy*yy], axis=-1)
    # Ignore the whole text bounding box, including JPEG ringing, while fitting.
    rows, cols = np.where(local_mask)
    region = np.zeros_like(local_mask)
    region[max(0, rows.min()-5):min(patch.shape[0], rows.max()+6),
           max(0, cols.min()-5):min(patch.shape[1], cols.max()+6)] = True
    context = ~region
    coefficients = np.linalg.lstsq(features[context], patch[context], rcond=None)[0]
    predicted = features @ coefficients
    residual = np.abs(predicted[context] - patch[context])
    if np.quantile(residual, 0.99) > 3 or np.std(patch[context].astype(float), axis=0).max() > 12:
        return False
    patch[region] = np.clip(np.rint(predicted[region]), 0, 255).astype(np.uint8)
    mask_view[region] = 255
    return True


def detect_logo(image, template):
    """Match known wordmarks near their expected positions, at native resolution."""
    height, width = image.shape[:2]
    variants = [
        (template, (820, 929), (1125, 1350), False),
        (np.array(Image.open(ASSETS / 'musinsa-logo-thin-mask.png')), (820, 929), (1125, 1350), False),
        (np.array(Image.open(ASSETS / 'musinsa-logo-top-mask.png')), (540, 25), (700, 840), True),
    ]
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    best = None
    for source, (base_x, base_y), (base_w, base_h), top in variants:
        sx, sy = width / base_w, height / base_h
        if top:
            sy = sx
        scaled = cv2.resize(source, (max(8, round(source.shape[1]*sx)),
                                    max(8, round(source.shape[0]*sy))))
        th, tw = scaled.shape
        expected_x, expected_y = round(base_x*sx), round(base_y*sy)
        margin = max(4, round(5*sx))
        x0, y0 = max(0, expected_x-margin), max(0, expected_y-margin)
        x1, y1 = min(width, expected_x+tw+margin), min(height, expected_y+th+margin)
        region = gray[y0:y1, x0:x1]
        if region.shape[0] < th or region.shape[1] < tw:
            continue
        scores = cv2.matchTemplate(region, scaled, cv2.TM_CCOEFF_NORMED)
        _, score, _, location = cv2.minMaxLoc(np.abs(scores))
        x, y = x0+location[0], y0+location[1]
        binary = (scaled > 120).astype(np.uint8)*255
        core = cv2.erode(binary, np.ones((3, 3), np.uint8)) > 0
        if core.sum() < 10:
            core = scaled > 220
        pixels = image[y:y+th, x:x+tw][core]
        confidence = max(float(np.mean(np.max(pixels, axis=1) < 110)),
                         float(np.mean(np.min(pixels, axis=1) > 150)))
        if (score >= 0.55 and confidence >= 0.88) or (score >= 0.4 and confidence >= 0.97):
            if best is None or score > best[0]:
                best = (score, confidence, x, y, tw, th, binary)
    if best is None:
        raise ValueError('Logo not confidently matched; left unchanged')
    _, confidence, x, y, tw, th, binary = best
    mask = np.zeros((height, width), np.uint8)
    mask[y:y+th, x:x+tw] = binary
    mask = cv2.dilate(mask, np.ones((5, 5), np.uint8))
    return mask, (x, y, x+tw, y+th), confidence


def repair(data, template, session):
    image = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError('Unreadable image')
    height, width = image.shape[:2]
    if min(height, width) < 512:
        raise ValueError('Unsupported dimensions; minimum edge is 512 pixels')
    mask, (x0, y0, x1, y1), confidence = detect_logo(image, template)
    repaired = image.copy()
    bounds = (max(0, x0-20), max(0, y0-20), min(width, x1+20), min(height, y1+20))
    if not smooth_background(repaired, mask, bounds):
        mask[max(0,y0-5):min(height,y1+5), max(0,x0-5):min(width,x1+5)] = 255
        # Scale only a local context crop if needed, never the full photograph.
        size = min(min(height, width), max(512, x1-x0+80, y1-y0+80))
        left = max(0, min(width-size, (x0+x1-size)//2))
        upper = max(0, min(height-size, (y0+y1-size)//2))
        crop = image[upper:upper+size, left:left+size]
        crop_mask = mask[upper:upper+size, left:left+size]
        small = cv2.resize(crop, (512, 512))
        small_mask = cv2.resize(crop_mask, (512, 512), interpolation=cv2.INTER_NEAREST)
        tensor = small[:, :, ::-1].transpose(2, 0, 1)[None].astype(np.float32) / 255
        mask_tensor = small_mask[None, None].astype(np.float32) / 255
        prediction = session.run(None, {'image': tensor, 'mask': mask_tensor})[0]
        filled = np.clip(prediction[0].transpose(1, 2, 0), 0, 255).astype(np.uint8)[:, :, ::-1]
        filled = cv2.resize(filled, (size, size))
        repaired[upper:upper+size, left:left+size][crop_mask > 0] = filled[crop_mask > 0]
    # AI Used remains restricted to its known lower-left location and exact design.
    ax0, ax1 = round(40*width/1125), round(190*width/1125)
    ay0, ay1 = round(1270*height/1350), round(1310*height/1350)
    reference = np.array(Image.open(ASSETS / 'ai-used-reference.png').convert('L'))
    reference = cv2.resize(reference, (ax1-ax0, ay1-ay0))
    gray = cv2.cvtColor(image[ay0:ay1, ax0:ax1], cv2.COLOR_BGR2GRAY)
    ai_score = float(cv2.matchTemplate(gray, reference, cv2.TM_CCOEFF_NORMED)[0, 0])
    ai_removed = ai_score >= 0.9
    if ai_removed:
        ai_mask = np.zeros(image.shape[:2], np.uint8)
        source = np.array(Image.open(ASSETS / 'ai-used-mask.png'))
        ai_mask[ay0:ay1, ax0:ax1] = cv2.resize(source, (ax1-ax0, ay1-ay0), interpolation=cv2.INTER_NEAREST)
        ai_mask = cv2.dilate(ai_mask, np.ones((5, 5), np.uint8))
        bounds = (max(0,ax0-10), max(0,ay0-10), min(width,ax1+10), min(height,ay1+10))
        if not smooth_background(repaired, ai_mask, bounds):
            repaired = cv2.inpaint(repaired, ai_mask, 5, cv2.INPAINT_NS)
        mask = cv2.bitwise_or(mask, ai_mask)
    assert np.array_equal(image[mask == 0], repaired[mask == 0])
    return repaired, confidence, ai_removed


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', nargs='?', default='images/no-logo/page-00001')
    parser.add_argument('--apply', action='store_true', help='Back up and overwrite originals')
    parser.add_argument('--limit', type=int, help='Process at most this many images')
    parser.add_argument('--threads', type=int, default=4, help='CPU threads per model session')
    parser.add_argument('--progress-json', action='store_true', help='Emit machine-readable progress events')
    parser.add_argument('--model', type=Path, default=Path(__file__).resolve().parents[1] / 'models/vision/lama_fp32.onnx')
    args = parser.parse_args()
    if args.threads < 1 or (args.limit is not None and args.limit < 1):
        parser.error('threads and limit must be positive')
    if not args.model.is_file():
        parser.error('Model missing. Run: python scripts/setup-logo-model.py')
    import onnxruntime as ort
    options = ort.SessionOptions()
    options.intra_op_num_threads = args.threads
    cv2.setNumThreads(1)
    session = ort.InferenceSession(str(args.model), sess_options=options, providers=['CPUExecutionProvider'])
    root = Path(args.directory).resolve()
    if not root.is_dir():
        parser.error(f'Not a directory: {root}')
    try:
        lock_handle = page_lock(root)
    except ValueError as exc:
        parser.error(str(exc))
    backup = root / '.logo-backup'
    preview = root / '.logo-preview'
    report_path = backup / 'report.json'
    report = json.loads(report_path.read_text('utf-8')) if report_path.exists() else {}
    template_path = Path(__file__).resolve().parent / 'assets/musinsa-logo-mask.png'
    template = np.array(Image.open(template_path).convert('L'))
    files = sorted(p for p in root.iterdir() if p.suffix.lower() in {'.jpg', '.jpeg', '.png'})
    if args.limit is not None:
        files = files[:args.limit]
    counts = {'processed': 0, 'ai_removed': 0, 'already_done': 0, 'failed': 0}
    def progress(path, status, **extra):
        if args.progress_json:
            print(json.dumps({'type': 'image', 'file': path.name, 'status': status, **extra}), flush=True)
        else:
            completed = counts['processed'] + counts['already_done'] + counts['failed']
            print(f'[{completed}/{len(files)}] {status.upper()} {path.name} {extra}', flush=True)
    for path in files:
        try:
            data = path.read_bytes()
            current_digest = digest(data)
            previous = report.get(path.name, {})
            if previous.get('output_sha256') == digest(data):
                if previous.get('version') == VERSION:
                    counts['already_done'] += 1
                    progress(path, 'already_done')
                    continue
                data = (backup / path.name).read_bytes()
            elif previous.get('pending_input_sha256') == current_digest:
                data = (backup / path.name).read_bytes()
            if (backup / path.name).exists():
                # Recover an interrupted write only when input still equals the backup.
                if digest(data) != digest((backup / path.name).read_bytes()):
                    raise ValueError('Changed since backup; refusing to overwrite existing backup')
            result, confidence, ai_removed = repair(data, template, session)
            params = [cv2.IMWRITE_JPEG_QUALITY, 98] if path.suffix.lower() != '.png' else []
            ok, encoded = cv2.imencode(path.suffix.lower(), result, params)
            if not ok:
                raise ValueError('Image encoding failed')
            output = encoded.tobytes()
            if args.apply:
                backup.mkdir(exist_ok=True)
                original = backup / path.name
                if not original.exists():
                    atomic_write(original, data)
                # Record output first: safe to resume whether replacement succeeds or not.
                report[path.name] = {'input_sha256': digest(data),
                                     'output_sha256': digest(output), 'confidence': confidence,
                                     'ai_removed': ai_removed, 'version': VERSION,
                                     'pending_input_sha256': current_digest}
                atomic_write(report_path, json.dumps(report, indent=2).encode('utf-8'))
                atomic_write(path, output)
            else:
                preview.mkdir(exist_ok=True)
                atomic_write(preview / path.name, output)
            counts['processed'] += 1
            counts['ai_removed'] += int(ai_removed)
            progress(path, 'processed', confidence=confidence, ai_removed=ai_removed)
        except Exception as exc:
            counts['failed'] += 1
            progress(path, 'failed', error=str(exc))
    print(json.dumps({'type': 'summary', **counts} if args.progress_json else counts), flush=True)
    lock_handle.close()
    raise SystemExit(1 if counts['failed'] else 0)


if __name__ == '__main__':
    main()
