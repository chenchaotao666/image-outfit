const account = require('../../../shared/account-api');
const photo = require('./closet-photo');
const pngPrefix = 'data:image/png;base64,';
// The current draft and its batch entry can both be sent to the view.
const maxInlinePreview = 400 * 1024;

async function temporaryImage(dataUrl, page, selector = '#cutout-preview', fileType = 'png') {
  const canvas = await new Promise(resolve => wx.createSelectorQuery().in(page)
    .select(selector).node().exec(result => resolve(result?.[0]?.node)));
  if (!canvas) throw Error('预览画布未就绪');
  const context = canvas.getContext('2d');
  const image = canvas.createImage();
  await new Promise((resolve,reject) => {
    image.onload = resolve;
    image.onerror = reject;
    image.src = dataUrl;
  });
  canvas.width = image.width;
  canvas.height = image.height;
  context.drawImage(image, 0, 0);
  const file = await new Promise((resolve,reject) => wx.canvasToTempFilePath({
    canvas, x:0, y:0, width:image.width, height:image.height,
    destWidth:image.width, destHeight:image.height, fileType, success:resolve, fail:reject
  }, page));
  return file.tempFilePath;
}

async function removeBackground(path, white, selection, page, selector) {
  const image = await photo.dataUrl(path);
  const {outlines, garmentBox, category, color} = Array.isArray(selection) ? {outlines:selection} : selection || {};
  const result = await account.call('/wardrobe/cutout', 'POST', {image, white,
    ...(outlines?.length ? {outlines} : {}),
    ...(garmentBox ? {garmentBox} : {}),
    ...(color ? {color} : {}), ...(category ? {shoes:/鞋|靴/.test(category)} : {})
  });
  if (!result?.image?.startsWith(pngPrefix) || result.image.length === pngPrefix.length)
    throw Error('抠图服务未返回有效图片，请重试');
  if (!wx.env?.USER_DATA_PATH) return result.image;
  try {
    return await temporaryImage(result.image, page, selector);
  } catch (error) {
    if (result.image.length <= maxInlinePreview) return result.image;
    console.warn('抠图预览导出失败', error?.errMsg || error?.message);
    throw Error('抠图已生成，预览加载失败，请重试');
  }
}
module.exports = {removeBackground, temporaryImage};
