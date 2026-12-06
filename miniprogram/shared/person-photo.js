const api = require('./account-api');
const {uid} = require('./closet-store');
const {isStorageFull, refreshSimulatorStorage} = require('./image-storage');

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

function photoError(error) {
  const reason = error?.errMsg || error?.message || '';
  if (isStorageFull(reason)) return '本机图片空间不足，请移除不用的照片后重试';
  if (/auth deny|permission|authorize|denied/i.test(reason)) return '请允许访问相册或相机后重试';
  if (/no such file|not found|不存在/i.test(reason)) return '照片已失效，请重新选择';
  return error?.message || '无法读取或保存人物照，请重新选择照片';
}

async function copyPhoto(src, size = 0) {
  if (!src) throw Error('未读取到照片，请重新选择');
  const fs = wx.getFileSystemManager();
  async function compressed() {
    const info=wx.getImageInfo && await new Promise(resolve=>wx.getImageInfo({src,success:resolve,fail:()=>resolve(null)}));
    const width=info?.width && info.height && Math.round(info.width*Math.min(1,1600/Math.max(info.width,info.height)));
    return new Promise((resolve,reject)=>wx.compressImage({src,quality:82,...(width?{compressedWidth:width}:{}),success:r=>resolve(r.tempFilePath),fail:reject}));
  }
  let source = src;
  if (wx.compressImage && (size > 2 * 1024 * 1024 || /\.hei[cf]$/i.test(src))) {
    source = await compressed().catch(() => src);
  }
  async function persist(file) {
    const ext = file.split('.').pop().match(/^(png|jpe?g|webp|heic|heif)$/i)?.[0] || 'jpg';
    const path = wx.env.USER_DATA_PATH + '/custom-model-' + uid() + '.' + ext;
    try {
      await new Promise((success,fail)=>fs.copyFile({srcPath:file,destPath:path,success,fail}));
    } catch (error) {
      discard(path);
      if (isStorageFull(error.errMsg || error.message) || !fs.readFile || !fs.writeFile) throw error;
      const {data} = await new Promise((success,fail)=>fs.readFile({filePath:file,success,fail}));
      try {
        await new Promise((success,fail)=>fs.writeFile({filePath:path,data,success,fail}));
      } catch (writeError) { discard(path); throw writeError; }
    }
    return path;
  }
  try { return await persist(source); }
  catch (error) {
    if (!isStorageFull(error.errMsg || error.message)) throw error;
    const refreshed=await refreshSimulatorStorage();
    if (wx.compressImage && source===src) {
      const smaller=await compressed().catch(()=>null);
      if(smaller)return persist(smaller);
    }
    if(refreshed)return persist(source);
    throw error;
  }
}

function replacePhoto(owner, path) {
  const key = storageKey(owner);
  const previous = wx.getStorageSync(key);
  if (path) wx.setStorageSync(key, path);
  else wx.removeStorageSync(key);
  if (previous !== path && !(wx.getStorageSync(key+'.gallery') || []).includes(previous)) discard(previous);
}

function gallery(owner) {
  if (!owner) return [];
  const key = storageKey(owner), current = savedPhoto(owner);
  const stored = wx.getStorageSync(key+'.gallery') || [];
  return [...new Set([current,...stored].filter(Boolean))].filter(path=>{
    try {wx.getFileSystemManager().accessSync(path);return true;} catch {return false;}
  }).map(path=>({path,active:path===current}));
}
function addPortrait(owner,path) {
  const key=storageKey(owner), paths=gallery(owner).map(row=>row.path);
  wx.setStorageSync(key+'.gallery',[...new Set([...paths,path])]);
  if(!savedPhoto(owner)) {
    try { wx.setStorageSync(key,path); }
    catch(error){wx.setStorageSync(key+'.gallery',paths);throw error;}
  }
}
function chooseDefault(owner,path) {
  const paths=gallery(owner).map(row=>row.path);
  if(!paths.includes(path)) throw Error('照片已移除');
  wx.setStorageSync(storageKey(owner)+'.gallery',paths);
  replacePhoto(owner,path);
}
function removePortrait(owner,path) {
  const paths=gallery(owner).map(row=>row.path).filter(p=>p!==path);
  wx.setStorageSync(storageKey(owner)+'.gallery',paths);
  if(savedPhoto(owner)===path)replacePhoto(owner,paths[0] || '');
  else discard(path);
}
module.exports = {savedPhoto, copyPhoto, photoError, replacePhoto, discard, gallery, addPortrait, chooseDefault, removePortrait};
