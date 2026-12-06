const api = require('./account-api');
const photoBase = api.BASE + '/wardrobe/photos/';

async function save(path, owner) {
  if (path.startsWith(photoBase)) return path;
  const image = await dataUrl(path);
  const {id} = await api.call('/wardrobe/photos','POST',{image},owner);
  if (!/^[a-f0-9]{64}$/.test(id)) throw Error('服务器未返回图片地址，请重试保存');
  return photoBase + id;
}
async function dataUrl(path) {
  if (path.startsWith('data:image/')) return path;
  if (path.startsWith(photoBase)) {
    const file = await new Promise((resolve,reject) => wx.downloadFile({url:path,success:resolve,fail:reject}));
    if (file.statusCode !== 200) throw Error('衣物图片下载失败，请重试');
    path = file.tempFilePath;
  }
  const data = await new Promise((resolve, reject) => wx.getFileSystemManager().readFile({
    filePath: path, encoding: 'base64', success: file => resolve(file.data),
    fail: () => reject(Error('图片读取失败，请重新选择'))
  }));
  const format = data.startsWith('iVBOR') ? 'png' : data.startsWith('UklGR') ? 'webp' : 'jpeg';
  return 'data:image/' + format + ';base64,' + data;
}
module.exports = {save,dataUrl};
