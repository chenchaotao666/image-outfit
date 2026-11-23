"""Generate one outfit preview, reading garment photos from stdin only."""
import base64
import io
import json
import os
from pathlib import Path
import sys
from contextlib import redirect_stdout

from PIL import Image, ImageChops, ImageOps

ROOT = Path(__file__).resolve().parent
if (ROOT / "runtime" / "hf").is_dir():
    os.environ.setdefault("HF_HOME", str(ROOT / "runtime" / "hf"))


def product_photo(photo):
    garment = ImageOps.exif_transpose(photo).convert("RGBA")
    garment.thumbnail((1500, 1500))
    rgb = Image.new("RGB", garment.size, "white")
    rgb.paste(garment, mask=garment.getchannel("A"))
    alpha = garment.getchannel("A")
    # Catalog tiles and transparent cutouts can have wide, empty square margins.
    if alpha.getextrema()[0] < 255:
        bounds = alpha.getbbox()
    else:
        solid = Image.new("RGB", rgb.size, rgb.getpixel((0, 0)))
        bands = ImageChops.difference(rgb, solid).split()
        mask = ImageChops.lighter(ImageChops.lighter(bands[0], bands[1]), bands[2])
        bounds = mask.point(lambda value: 255 if value > 20 else 0).getbbox()
        if bounds and (bounds[2]-bounds[0]) * (bounds[3]-bounds[1]) < rgb.width * rgb.height * 0.12:
            return rgb
    if bounds:
        margin = round(max(bounds[2] - bounds[0], bounds[3] - bounds[1]) * 0.07)
        rgb = rgb.crop((max(0, bounds[0]-margin), max(0, bounds[1]-margin),
                        min(rgb.width, bounds[2]+margin), min(rgb.height, bounds[3]+margin)))
    return rgb


def generate(request):
    from fashn_vton import TryOnPipeline

    model = request["model"]
    if model not in ("female", "male"):
        raise ValueError("Unknown model")
    source = ROOT.parents[1] / "config" / "mock" / "photos" / f"{model}-full-body.jpg"
    with Image.open(source) as preset:
        person = ImageOps.exif_transpose(preset).convert("RGB")
    pipeline = TryOnPipeline(weights_dir=os.getenv("TRYON_WEIGHTS") or str(ROOT / "runtime" / "weights"))
    for category in ("tops", "bottoms"):
        data = request.get(category)
        if data is None:
            continue
        with Image.open(io.BytesIO(base64.b64decode(data.split(",", 1)[1], validate=True))) as photo:
            garment = product_photo(photo)
        person = pipeline(person_image=person, garment_image=garment, category=category,
                          garment_photo_type="flat-lay", segmentation_free=False, guidance_scale=2.5).images[0]
    output = io.BytesIO()
    person.save(output, format="JPEG", quality=90)
    return output.getvalue()


if __name__ == "__main__":
    with redirect_stdout(sys.stderr):
        jpeg = generate(json.load(sys.stdin))
    sys.stdout.buffer.write(jpeg)
