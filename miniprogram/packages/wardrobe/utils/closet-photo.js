const store = require('./closet-store');
function isStorageFull(reason) {
  return /quota|ENOSPC|no space left|not enough (disk )?space|storage.{0,45}(limit|exceed|full)|exceed.{0,45}storage|空间不足|存储.{0,12}上限/i.test(reason);
}

function digest(path) {
  if (!wx.getFileInfo) return Promise.resolve(null);
  return new Promise(resolve => wx.getFileInfo({
    filePath:path, digestAlgorithm:'sha1', success:resolve, fail:() => resolve(null)
  }));
}

async function existingCopy(fs, dir, info) {
  if (!info?.digest || !fs.readdir || !fs.getFileInfo) return;
  const names = await new Promise(resolve => fs.readdir({dirPath:dir,success:r=>resolve(r.files),fail:()=>resolve([])}));
  for (const name of names) {
    if (!/^closet-[a-z0-9]+\.(png|jpe?g|webp)$/i.test(name)) continue;
    const file = dir + '/' + name;
    const size = await new Promise(resolve => fs.getFileInfo({filePath:file,success:r=>resolve(r.size),fail:()=>resolve(-1)}));
    if (size === info.size && (await digest(file))?.digest === info.digest) return file;
  }
}

async function save(path) {
  if (wx.saveWardrobePhoto) return wx.saveWardrobePhoto(path);
  const fs = wx.getFileSystemManager?.();
  const dir = wx.env?.USER_DATA_PATH;
  if (dir && fs?.copyFile) {
    const info = await digest(path);
    const hash = /^[a-f0-9]{40}$/i.test(info?.digest) ? info.digest : '';
    const extension = (path.match(/\.(png|jpe?g|webp)$/i)?.[1] || 'png').toLowerCase();
    const dest = dir + '/closet-' + (hash || store.uid()) + '.' + extension;
    if (hash && (await digest(dest))?.digest === hash) return dest;
    try {
      await new Promise((resolve,reject) => fs.copyFile({srcPath:path,destPath:dest,success:resolve,fail:reject}));
      return dest;
    } catch (error) {
      let reason = error?.errMsg || error?.message || '';
      if (!isStorageFull(reason) && fs.readFile && fs.writeFile) {
        try {
          const {data} = await new Promise((resolve,reject) => fs.readFile({filePath:path, success:resolve, fail:reject}));
          await new Promise((resolve,reject) => fs.writeFile({filePath:dest, data, success:resolve, fail:reject}));
          return dest;
        } catch (fallbackError) {
          reason = fallbackError?.errMsg || fallbackError?.message || reason;
        }
      }
      if (isStorageFull(reason)) {
        // Older wardrobe versions used random filenames. An identical saved photo
        // can still be reused even when there is no room for another copy.
        const existing = await existingCopy(fs, dir, info);
        if (existing) return existing;
        throw Error('小程序图片存储空间不足，当前编辑内容已保留');
      }
      if (/no such file|not found|不存在/i.test(reason)) throw Error('照片文件已失效，请重新选择');
      throw Error('无法写入照片，请重试保存');
    }
  }
  if (typeof fetch === 'function') {
    const blob = await (await fetch(path)).blob();
    return new Promise((resolve,reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }
  throw Error('无法保存照片');
}
async function transform(path,options,page) {
  const info=await new Promise((resolve,reject)=>wx.getImageInfo({src:path,success:resolve,fail:reject}));
  const size=1000,fit=Math.min(size/info.width,size/info.height),width=info.width*fit,height=info.height*fit;
  const ctx=wx.createCanvasContext('upload-export',page);
  ctx.clearRect(0,0,size,size);ctx.save();ctx.translate(size/2+options.x*10,size/2+options.y*10);ctx.rotate(options.rotation*Math.PI/180);ctx.scale(options.scale*options.flipX,options.scale*options.flipY);ctx.drawImage(info.path||path,-width/2,-height/2,width,height);ctx.restore();
  await new Promise(resolve=>ctx.draw(false,resolve));
  const result=await new Promise((resolve,reject)=>wx.canvasToTempFilePath({canvasId:'upload-export',x:0,y:0,width:size,height:size,destWidth:size,destHeight:size,fileType:'png',success:resolve,fail:reject},page));
  return result.tempFilePath;
}
async function dataUrl(path) {
  if (path.startsWith('data:image/')) return path;
  const data = await new Promise((resolve, reject) => wx.getFileSystemManager().readFile({
    filePath: path, encoding: 'base64', success: file => resolve(file.data),
    fail: () => reject(Error('图片读取失败，请重新选择'))
  }));
  const format = data.startsWith('iVBOR') ? 'png' : data.startsWith('UklGR') ? 'webp' : 'jpeg';
  return 'data:image/' + format + ';base64,' + data;
}
module.exports={save,transform,dataUrl,isStorageFull};
