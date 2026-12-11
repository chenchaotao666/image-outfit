"""Download and checksum the local LaMa model used by remove-musinsa-logo.py."""
import hashlib
import argparse
import shutil
from pathlib import Path
import urllib.request

MODEL = Path(__file__).resolve().parents[1] / 'models/vision/lama_fp32.onnx'
SHA256 = '1faef5301d78db7dda502fe59966957ec4b79dd64e16f03ed96913c7a4eb68d6'
URL = 'https://huggingface.co/Carve/LaMa-ONNX/resolve/c3c0c9e/lama_fp32.onnx'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--mirror', action='store_true', help='Download from hf-mirror.com; same SHA-256 required')
    args = parser.parse_args()
    if MODEL.exists() and hashlib.sha256(MODEL.read_bytes()).hexdigest() == SHA256:
        print(f'Model ready: {MODEL}')
        return
    MODEL.parent.mkdir(parents=True, exist_ok=True)
    temporary = MODEL.with_suffix('.onnx.download')
    print('Downloading LaMa (208 MB)...', flush=True)
    url = URL.replace('huggingface.co', 'hf-mirror.com') if args.mirror else URL
    with urllib.request.urlopen(url, timeout=60) as response, temporary.open('wb') as output:
        shutil.copyfileobj(response, output)
    if hashlib.sha256(temporary.read_bytes()).hexdigest() != SHA256:
        raise ValueError('Model checksum mismatch; download not installed')
    temporary.replace(MODEL)
    print(f'Model ready: {MODEL}')


if __name__ == '__main__':
    main()
