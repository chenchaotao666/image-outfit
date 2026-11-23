// Read a small preview. Only transparent and near-white pixels count as empty.
function visibleBounds(pixels, width, height) {
  let left = width, right = -1, top = height, bottom = -1;
  // A white garment on a transparent cutout must keep its opaque white pixels.
  const transparentCorners = [0, width-1, (height-1)*width, height*width-1]
    .filter(i => pixels[4*i+3] < 10).length;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = 4 * (y * width + x);
      if (pixels[i + 3] < 10) continue;
      if (transparentCorners < 2 && Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) >= 248) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  if (right < left) return {};
  // One sample pixel keeps antialiased hems inside the outline.
  return {left:Math.max(0,left-1)/width, right:Math.min(width,right+2)/width,
    top:Math.max(0,top-1)/height, bottom:Math.min(height,bottom+2)/height};
}

async function measureGarment(src, width, height) {
  const metrics = {ratio:height/width};
  try {
    const scale = Math.min(1, 192 / Math.max(width,height));
    const w = Math.max(1,Math.round(width*scale)), h = Math.max(1,Math.round(height*scale));
    const canvas = wx.createOffscreenCanvas({type:'2d', width:w, height:h});
    const ctx = canvas.getContext('2d');
    const image = canvas.createImage();
    const path = /^https?:\/\//.test(src) ? await new Promise((resolve,reject) =>
      wx.getImageInfo({src,success:info => resolve(info.path),fail:reject})) : src;
    await new Promise((resolve,reject) => {
      image.onload = resolve;
      image.onerror = reject;
      image.src = path;
    });
    ctx.drawImage(image,0,0,w,h);
    Object.assign(metrics, visibleBounds(ctx.getImageData(0,0,w,h).data,w,h));
  } catch {
    // The natural image dimensions still give us its aspect-fit rectangle.
  }
  return metrics;
}
module.exports = {visibleBounds, measureGarment};
