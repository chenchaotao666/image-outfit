const {save,dataUrl} = require('../../../shared/wardrobe-photo');
const {isStorageFull} = require('../../../shared/image-storage');
async function transform(path,options,page) {
  const info=await new Promise((resolve,reject)=>wx.getImageInfo({src:path,success:resolve,fail:reject}));
  const size=1000,fit=Math.min(size/info.width,size/info.height),width=info.width*fit,height=info.height*fit;
  const ctx=wx.createCanvasContext('upload-export',page);
  ctx.clearRect(0,0,size,size);ctx.save();ctx.translate(size/2+options.x*10,size/2+options.y*10);ctx.rotate(options.rotation*Math.PI/180);ctx.scale(options.scale*options.flipX,options.scale*options.flipY);ctx.drawImage(info.path||path,-width/2,-height/2,width,height);ctx.restore();
  await new Promise(resolve=>ctx.draw(false,resolve));
  const result=await new Promise((resolve,reject)=>wx.canvasToTempFilePath({canvasId:'upload-export',x:0,y:0,width:size,height:size,destWidth:size,destHeight:size,fileType:'png',success:resolve,fail:reject},page));
  return result.tempFilePath;
}
module.exports={save,transform,dataUrl,isStorageFull};
