const account = require('../../../shared/account-api');
const photo = require('./closet-photo');
const pngPrefix = 'data:image/png;base64,';
// The current draft and its batch entry can both be sent to the view.
const maxInlinePreview = 400 * 1024;

async function saveCutout(image) {
  if (!wx.env?.USER_DATA_PATH || !image.startsWith(pngPrefix)) return image;
  const destination = wx.env.USER_DATA_PATH + '/cutout-' + require('./closet-store').uid() + '.png';
  const payload = image.slice(pngPrefix.length);
  const fs = wx.getFileSystemManager();
  try {
    const binary = wx.base64ToArrayBuffer ? wx.base64ToArrayBuffer(payload) : null;
    await new Promise((resolve, reject) => fs.writeFile({
      filePath:destination, ...(binary ? {data:binary} : {data:payload, encoding:'base64'}),
      success:resolve, fail:reject
    }));
  } catch (error) {
    const reason = error?.errMsg || error?.message || '';
    console.warn('服饰抠图文件写入失败', reason);
    throw Error(photo.isStorageFull(reason)
      ? '小程序图片存储空间不足，当前编辑内容已保留' : '抠图已生成，图片文件写入失败，请重试保存');
  }
  return destination;
}

async function temporaryPng(dataUrl, page) {
  const canvas = await new Promise(resolve => wx.createSelectorQuery().in(page)
    .select('#cutout-preview').node().exec(result => resolve(result?.[0]?.node)));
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
    destWidth:image.width, destHeight:image.height, fileType:'png', success:resolve, fail:reject
  }, page));
  return file.tempFilePath;
}

async function removeBackground(path, white, outlines, page) {
  const image = await photo.dataUrl(path);
  const result = await account.call('/wardrobe/cutout', 'POST', {image, white, ...(outlines ? {outlines} : {})});
  if (!result?.image?.startsWith(pngPrefix) || result.image.length === pngPrefix.length)
    throw Error('抠图服务未返回有效图片，请重试');
  if (!wx.env?.USER_DATA_PATH) return result.image;
  try {
    return await temporaryPng(result.image, page);
  } catch (error) {
    if (result.image.length <= maxInlinePreview) return result.image;
    console.warn('抠图预览导出失败', error?.errMsg || error?.message);
    throw Error('抠图已生成，预览加载失败，请重试');
  }
}
module.exports = {removeBackground, saveCutout};
