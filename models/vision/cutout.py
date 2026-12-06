"""Create a foreground or selected garment cutout in memory."""
import base64
import io
import json
import sys
from pathlib import Path

import numpy as np
import onnxruntime as ort
from PIL import Image, ImageOps

Image.MAX_IMAGE_PIXELS = 24000000

def foreground_mask(source):
    pixels = np.asarray(source.convert('RGB').resize((320, 320), Image.Resampling.LANCZOS), dtype=np.float32)
    pixels /= max(float(pixels.max()), 1.0)
    pixels = (pixels - np.array([.485, .456, .406], dtype=np.float32)) / np.array([.229, .224, .225], dtype=np.float32)
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    session = ort.InferenceSession(str(Path(__file__).parent / 'u2netp.onnx'), sess_options=options, providers=['CPUExecutionProvider'])
    mask = session.run(None, {session.get_inputs()[0].name: pixels.transpose(2, 0, 1)[None]})[0][0, 0]
    span = float(mask.max() - mask.min())
    if span < .001:
        raise ValueError('No foreground detected')
    mask = (mask - mask.min()) / span
    return Image.fromarray(np.uint8(np.clip(mask, 0, 1) * 255)).resize(source.size, Image.Resampling.LANCZOS)


def garment_mask(source, outlines):
    import cv2

    # A model may locate the right garment with only four corner points.
    # Use its region as a starting estimate and segment the pixels inside it.
    preview = source.copy()
    preview.thumbnail((850, 850), Image.Resampling.LANCZOS)
    pixels = np.asarray(preview)
    visible = pixels[:, :, 3] > 0
    lab = cv2.cvtColor(pixels[:, :, :3], cv2.COLOR_RGB2LAB).astype(np.float32)
    region = np.zeros(visible.shape, np.uint8)
    seeds = np.zeros_like(visible)
    for outline in outlines:
        points = np.rint(np.asarray(outline) * [(preview.width-1)/1000, (preview.height-1)/1000]).astype(np.int32)
        piece = np.zeros_like(region)
        cv2.fillPoly(piece, [points], 1)
        hull = cv2.convexHull(points)
        # Some model paths trace both sides of a seam and leave only a thin rim.
        # Recover an initial search region for this piece; the pixels decide the final shape.
        narrow_outline = piece.sum() < .24 * cv2.contourArea(hull)
        if narrow_outline:
            cv2.fillConvexPoly(piece, hull, 1)
        piece[~visible] = 0
        if piece.sum() < 5:
            continue
        depth = cv2.distanceTransform(np.pad(piece, 1), cv2.DIST_L2, 5)[1:-1, 1:-1]
        core = depth >= .35 * depth.max()
        colors = lab[core]
        distances = np.linalg.norm(colors - np.median(colors, axis=0), axis=1)
        # Anchor representative interior pixels so GrabCut cannot erase a plain shirt
        # when part of the same fabric also occurs outside the estimated outline.
        seeds[core] |= distances <= np.percentile(distances, 15)
        if narrow_outline:
            # A seam can also omit the shoulders or hem. Follow connected pixels
            # of the interior color, while limiting growth into a similar backdrop.
            distance = np.linalg.norm(lab - np.median(colors, axis=0), axis=2)
            similar = visible & (distance <= np.clip(np.percentile(distances, 80) + 12, 18, 40))
            _, components = cv2.connectedComponents(similar.astype(np.uint8))
            ids, counts = np.unique(components[core & similar], return_counts=True)
            if len(ids):
                extension = components == ids[counts.argmax()]
                if np.count_nonzero(extension & (piece > 0)) >= .25 * piece.sum() and extension.sum() <= piece.sum() * 3:
                    piece = extension.astype(np.uint8)
        region |= piece
    if region.sum() < 5 or not seeds.any():
        raise ValueError('Garment region too small')
    _, _, width, height = cv2.boundingRect(region)
    radius = max(2, round(min(width, height) * .12))
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * radius + 1, 2 * radius + 1))
    nearby = cv2.dilate(region, kernel) > 0
    region = region.astype(bool)
    labels = np.zeros(region.shape, np.uint8)
    labels[nearby] = cv2.GC_PR_BGD
    labels[region] = cv2.GC_PR_FGD
    labels[seeds] = cv2.GC_FGD
    labels[~visible] = cv2.GC_BGD
    if np.count_nonzero((labels & 1) == 0) >= 5:
        cv2.setNumThreads(2)
        cv2.grabCut(np.ascontiguousarray(pixels[:, :, :3]), labels, None,
                    np.zeros((1, 65), np.float64), np.zeros((1, 65), np.float64),
                    4, cv2.GC_INIT_WITH_MASK)
    foreground = (labels & 1) != 0
    if np.count_nonzero(foreground & region) < region.sum() * .2:
        raise ValueError('Inconsistent garment segmentation')
    mask = Image.fromarray(foreground.astype(np.uint8) * 255)
    return mask.resize(source.size, Image.Resampling.LANCZOS)


def guided_garment_mask(source, outlines, box, color):
    """Use the complete garment box independently from the possibly partial outline."""
    import cv2
    cv2.setNumThreads(2)
    preview = source.copy()
    preview.thumbnail((850, 850), Image.Resampling.LANCZOS)
    pixels = np.asarray(preview)
    rgb = np.ascontiguousarray(pixels[:, :, :3])
    h, w = rgb.shape[:2]
    left, top, right, bottom = np.rint(np.array(box) * [w, h, w, h] / 1000).astype(int)
    bw, bh = right-left, bottom-top
    if min(bw, bh) < 3:
        raise ValueError('Garment box too small')
    yy, xx = np.ogrid[:h, :w]
    dx = (xx-(left+right)/2) / bw
    dy = (yy-(top+bottom)/2) / bh
    inside = (abs(dx) <= .5) & (abs(dy) <= .5)
    search = (abs(dx) < .67) & (abs(dy) < .65) & (pixels[:, :, 3] > 0)
    hint = np.zeros((h, w), np.uint8)
    for path in outlines or []:
        points = np.rint(np.array(path) * [(w-1)/1000, (h-1)/1000]).astype(np.int32)
        cv2.fillPoly(hint, [points], 1)

    # Keep the body silhouette as a soft prior. The inner T-shirt, trousers and
    # shoes are separated below using appearance and their own individual boxes.
    body = np.asarray(foreground_mask(preview))
    material = inside & (body >= 90)
    if material.sum() < .06 * bw * bh:
        material = inside & (pixels[:, :, 3] > 0)
    lab = cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB).astype(np.float32)
    sample = material & (abs(dy)<.40)
    if not sample.any():
        raise ValueError('Missing garment evidence')
    if color:
        target = cv2.cvtColor(np.uint8([[color]]), cv2.COLOR_RGB2LAB)[0, 0]
        delta = lab-target
        delta[:, :, 0] *= .38  # catalogue colours describe a family, not an exposure
        score = np.linalg.norm(delta, axis=2)
        sample &= score <= np.percentile(score[sample], 48)
    elif (sample & (hint > 0)).sum() > .15*sample.sum():
        sample &= hint > 0
    median = np.median(lab[sample], axis=0)
    distance = np.linalg.norm(lab-median, axis=2)
    spread = np.clip(np.percentile(distance[sample], 88)+8, 15, 46)
    similar = distance < spread
    region = search & (similar | ((hint > 0) & (body > 95)))
    core = material & similar & (abs(dy)<.42)
    if not core.any():
        raise ValueError('No garment core')
    labels = np.zeros((h, w), np.uint8)
    labels[search] = cv2.GC_PR_BGD
    labels[region] = cv2.GC_PR_FGD
    labels[core & (distance <= np.percentile(distance[core], 26))] = cv2.GC_FGD
    # When the fabric is cool or neutral, exposed skin connected to surrounding
    # pixels can otherwise be absorbed into a short sleeve (especially in shadow).
    chroma = cv2.cvtColor(rgb, cv2.COLOR_RGB2YCrCb)
    fabric_cr = np.median(chroma[:, :, 1][sample])
    if fabric_cr < 133 and color:
        skin = (chroma[:, :, 1] >= max(139, fabric_cr+13)) & (chroma[:, :, 2] < 126)
        skin &= np.linalg.norm(lab[:, :, 1:]-median[1:], axis=2) > 15
        labels[skin & (distance > spread)] = cv2.GC_BGD
    labels[pixels[:, :, 3] == 0] = cv2.GC_BGD
    if not np.any(labels == cv2.GC_BGD):
        labels[[0, -1], :] = cv2.GC_BGD
        labels[:, [0, -1]] = cv2.GC_BGD
    cv2.grabCut(rgb, labels, None, np.zeros((1, 65), np.float64),
                np.zeros((1, 65), np.float64), 4, cv2.GC_INIT_WITH_MASK)
    mask = (labels & 1).astype(np.uint8)
    count, components, stats, _ = cv2.connectedComponentsWithStats(mask)
    keep = [i for i in range(1,count) if stats[i,cv2.CC_STAT_AREA] >= max(4, bw*bh*.004)
            and np.any(core & (components == i))]
    mask = np.isin(components, keep).astype(np.uint8)
    _, _, mw, mh = cv2.boundingRect(mask)
    if mw < bw*.39 or mh < bh*.49 or np.count_nonzero(mask & inside) < bw*bh*.12:
        raise ValueError('Incomplete garment')
    if color and np.median(score[mask > 0]) > 56:
        raise ValueError('Garment color mismatch')
    return Image.fromarray(mask * 255).resize(source.size, Image.Resampling.LANCZOS)


def bring_shoes_together(image):
    """Remove the standing gap between shoes without altering either shoe."""
    import cv2
    mask = np.asarray(image.getchannel('A')) > 127
    _, components, stats, _ = cv2.connectedComponentsWithStats(mask.astype(np.uint8))
    if len(stats) < 3:
        return image
    ids = sorted(range(1,len(stats)), key=lambda i: stats[i,4], reverse=True)
    a,b = sorted(ids[:2], key=lambda i: stats[i,0])
    if stats[b,4] < stats[a,4]*.33 or stats[a,4] < stats[b,4]*.33:
        return image
    if sum(stats[i,4] for i in ids[2:]) > mask.sum()*.02:
        return image
    gap = int(stats[b,0]-stats[a,0]-stats[a,2])
    gutter = max(4, round(image.height*.08))
    if gap <= gutter+4:
        return image
    split = int(stats[b,0]-gap//2)
    shift = gap-gutter
    result = Image.new('RGBA',(image.width-shift,image.height))
    result.paste(image.crop((0,0,split,image.height)),(0,0))
    result.alpha_composite(image.crop((split,0,image.width,image.height)),(split-shift,0))
    return result


def cutout(data):
    source = Image.open(io.BytesIO(base64.b64decode(data['image'].split(',', 1)[1], validate=True)))
    source = ImageOps.exif_transpose(source).convert('RGBA')
    source.thumbnail((1600, 1600), Image.Resampling.LANCZOS)
    outlines = data.get('outlines')
    box = data.get('garmentBox')
    if not box and outlines and data.get('colorRGB'):
        # Older recognitions can omit a box. Colours still help reject bare skin.
        points = np.concatenate([np.asarray(path) for path in outlines])
        box = [*points.min(axis=0), *points.max(axis=0)]
    if box:
        alpha = guided_garment_mask(source, outlines, box, data.get('colorRGB'))
    else:
        alpha = garment_mask(source, outlines) if outlines else foreground_mask(source)
    # Preserve transparent pixels already present in the original image.
    alpha = Image.fromarray(np.uint8(np.asarray(alpha, dtype=np.float32) * np.asarray(source.getchannel('A'), dtype=np.float32) / 255))
    source.putalpha(alpha)
    if outlines or box:
        bounds = alpha.point(lambda x: 255 if x > 16 else 0).getbbox()
        if not bounds:
            raise ValueError('Empty garment')
        source = source.crop(bounds)
        if data.get('shoes'):
            source = bring_shoes_together(source)
    if data.get('white'):
        background = Image.new('RGBA', source.size, 'white')
        source = Image.alpha_composite(background, source)
    else:
        # Hidden RGB from the original photograph needlessly inflates transparent PNGs.
        transparent = source.getchannel('A').point(lambda a: 255 if a == 0 else 0)
        source.paste((0, 0, 0, 0), (0, 0, source.width, source.height), transparent)
    output = io.BytesIO()
    source.save(output, format='PNG')
    return {'image': 'data:image/png;base64,' + base64.b64encode(output.getvalue()).decode('ascii')}

if __name__ == '__main__':
    try:
        print(json.dumps(cutout(json.load(sys.stdin))))
    except Exception as error:
        print(type(error).__name__, file=sys.stderr)
        sys.exit(1)
