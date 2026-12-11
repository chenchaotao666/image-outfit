"""Remove the fixed MUSINSA overlay locally; preview by default, --apply overwrites.

Install: python -m pip install -r scripts/requirements-logo.txt
Run: python scripts/remove-musinsa-logo.py images/no-logo/page-00001 --apply
Setup model first: python scripts/setup-logo-model.py (see remove-musinsa-logo.md).
Original bytes and a resumable report are kept in DIRECTORY/.logo-backup/.
Only the 1125x1350 MUSINSA layout is supported. Clothing logos are untouched.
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

VERSION = 4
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


def repair(data, template, session):
    image = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError('Unreadable image')
    if image.shape[:2] != (1350, 1125):
        raise ValueError('Unsupported dimensions; expected 1125x1350')
    # Validate solid black OR white lettering before touching the image.
    patch = image[929:980, 820:1072]
    core = cv2.erode(template, np.ones((3, 3), np.uint8)) > 0
    pixels = patch[core]
    black = float(np.mean(np.max(pixels, axis=1) < 90))
    white = float(np.mean(np.min(pixels, axis=1) > 170))
    confidence = max(black, white)
    shape_score = abs(float(cv2.matchTemplate(cv2.cvtColor(patch, cv2.COLOR_BGR2GRAY),
                                              template, cv2.TM_CCOEFF_NORMED)[0, 0]))
    if confidence < 0.97 or shape_score < 0.5:
        raise ValueError(f'Logo not confidently matched ({confidence:.3f}); left unchanged')
    mask = np.zeros(image.shape[:2], np.uint8)
    mask[929:980, 820:1072] = template
    # Include antialiasing and JPEG ringing around the letters, not a rectangle.
    mask = cv2.dilate(mask, np.ones((5, 5), np.uint8))
    repaired = image.copy()
    # Only paste masked pixels from a 512x512 context crop back into the original.
    if not smooth_background(repaired, mask, (800, 909, 1092, 1000)):
        # A solid text-area mask avoids glyph-shaped texture artifacts in LaMa.
        mask[924:985, 815:1077] = 255
        crop = image[700:1212, 613:1125]
        crop_mask = mask[700:1212, 613:1125]
        tensor = crop[:, :, ::-1].transpose(2, 0, 1)[None].astype(np.float32) / 255
        mask_tensor = crop_mask[None, None].astype(np.float32) / 255
        prediction = session.run(None, {'image': tensor, 'mask': mask_tensor})[0]
        filled = np.clip(prediction[0].transpose(1, 2, 0), 0, 255).astype(np.uint8)[:, :, ::-1]
        repaired[700:1212, 613:1125][crop_mask > 0] = filled[crop_mask > 0]
    # Match the complete AI Used mark, so clothing/backgrounds are not mistaken for text.
    reference = np.array(Image.open(ASSETS / 'ai-used-reference.png').convert('L'))
    gray = cv2.cvtColor(image[1270:1310, 40:190], cv2.COLOR_BGR2GRAY)
    ai_score = float(cv2.matchTemplate(gray, reference, cv2.TM_CCOEFF_NORMED)[0, 0])
    ai_removed = ai_score >= 0.9
    if ai_removed:
        ai_mask = np.zeros(image.shape[:2], np.uint8)
        ai_mask[1270:1310, 40:190] = np.array(Image.open(ASSETS / 'ai-used-mask.png'))
        ai_mask = cv2.dilate(ai_mask, np.ones((5, 5), np.uint8))
        if not smooth_background(repaired, ai_mask, (30, 1260, 200, 1320)):
            repaired = cv2.inpaint(repaired, ai_mask, 5, cv2.INPAINT_NS)
        mask = cv2.bitwise_or(mask, ai_mask)
    # Inpainting must never modify pixels outside the mask before JPEG encoding.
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
