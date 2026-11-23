const api = require('../../../shared/account-api');
const {uid} = require('../../../shared/closet-store');

function storageKey(owner) {
  return 'try-on.custom-model.' + api.BASE + '.' + owner;
}

function savedPhoto(owner) {
  if (!owner) return '';
  const path = wx.getStorageSync(storageKey(owner));
  if (!path) return '';
  try {
    wx.getFileSystemManager().accessSync(path);
    return path;
  } catch {
    return '';
  }
}

function discard(path) {
  if (!path || !path.startsWith(wx.env.USER_DATA_PATH + '/custom-model-')) return;
  try { wx.getFileSystemManager().unlinkSync(path); } catch { /* Already removed. */ }
}

async function copyPhoto(src) {
  const info = await new Promise((resolve,reject) => wx.getImageInfo({src,success:resolve,fail:reject}));
  const ext = /^[a-z0-9]+$/i.test(info.type || '') ? info.type : 'jpg';
  const path = wx.env.USER_DATA_PATH + '/custom-model-' + uid() + '.' + ext;
  await new Promise((resolve,reject) => wx.getFileSystemManager().copyFile({
    srcPath:info.path || src, destPath:path, success:resolve, fail:reject
  }));
  return path;
}

function replacePhoto(owner, path) {
  const key = storageKey(owner);
  const previous = wx.getStorageSync(key);
  if (path) wx.setStorageSync(key, path);
  else wx.removeStorageSync(key);
  if (previous !== path) discard(previous);
}

module.exports = {savedPhoto, copyPhoto, replacePhoto, discard};
