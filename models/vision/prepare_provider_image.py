"""Image encoding only; no landmarks, segmentation or feature detection."""
import base64, io, json, sys
from PIL import Image, ImageDraw, ImageOps

data = json.load(sys.stdin)
image = ImageOps.exif_transpose(Image.open(io.BytesIO(base64.b64decode(data['face'].split(',')[1])))).convert('RGB')
if data.get('excludeOutlines'):
    draw = ImageDraw.Draw(image)
    for contour in data['excludeOutlines']:
        draw.polygon([(round(x*(image.width-1)/1000), round(y*(image.height-1)/1000)) for x, y in contour], fill='white')
if data.get('outlines'):
    mask = Image.new('L', image.size, 0)
    draw = ImageDraw.Draw(mask)
    for contour in data['outlines']:
        points = [(round(x*(image.width-1)/1000), round(y*(image.height-1)/1000)) for x, y in contour]
        draw.polygon(points, fill=255)
    image = Image.composite(image, Image.new('RGB', image.size, 'white'), mask).crop(mask.getbbox())
elif data.get('box'):
    left, top, right, bottom = data['box']
    w, h = image.size
    image = image.crop((int(left*w/1000), int(top*h/1000),
                        min(w, int(right*w/1000)+1), min(h, int(bottom*h/1000)+1)))
limit = min(2560, max(48, int(data.get('maxSize', 2560))))
image.thumbnail((limit, limit))
def encode(im, quality):
    out = io.BytesIO()
    im.save(out, format='JPEG', quality=quality)
    return 'data:image/jpeg;base64,' + base64.b64encode(out.getvalue()).decode('ascii')
result = {'face': encode(image, 95), 'width': image.width, 'height': image.height}
image.thumbnail((640, 800))
result['preview'] = encode(image, 78)
print(json.dumps(result))
