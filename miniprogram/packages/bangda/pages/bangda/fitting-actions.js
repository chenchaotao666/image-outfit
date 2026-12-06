const {fittingScenes,outfitOccasions} = require('../../../../shared/outfit-scenes');
const drawLookPiece = require('../../../../shared/draw-look-piece');
const api = require('../../../../shared/account-api');
const wardrobe = require('../../../../shared/closet-store');
const navigation = require('../../../../shared/wardrobe-navigation');
const customModel = require('../../../../shared/person-photo');

const {addTemplatePiece} = require('../../utils/outfit-templates');

const modelOptions = ['auto', 'custom'];

function modelPreferenceKey(owner) {
  return 'try-on.selected-model.' + api.BASE + '.' + (owner || 'guest');
}

async function sourceImage(src) {
  if (src.startsWith('data:image/')) return src;
  const info = await new Promise((resolve,reject) => wx.getImageInfo({src,success:resolve,fail:reject}));
  const path = info.path || src;
  const read = filePath => new Promise((resolve,reject) => wx.getFileSystemManager().readFile({
    filePath, encoding:'base64', success:file=>resolve(file.data), fail:reject
  }));
  let data = await read(path);
  if (data.length > 5.3*1024*1024 || info.width * info.height > 24000000 || Math.max(info.width, info.height) > 8192 || !/^(iVBOR|\/9j\/)/.test(data)) {
    const file = await new Promise((resolve,reject) => wx.compressImage({src:path,quality:85,compressedWidth:Math.min(info.width,1280),success:resolve,fail:reject}));
    data = await read(file.tempFilePath);
  }
  const type = data.startsWith('iVBOR') ? 'png' : 'jpeg';
  if (!/^(iVBOR|\/9j\/)/.test(data) || data.length > Math.ceil(4*1024*1024/3)*4) throw Error('请使用 4 MB 以内的 JPEG 或 PNG 参考图');
  return 'data:image/' + type + ';base64,' + data;
}

async function renderBoard(pieces, images, portrait, background) {
  if (pieces.length === 1 || !wx.createOffscreenCanvas) return;
  // Individual files remain full-detail references, even on devices without a canvas exporter.
  const size = 1024;
  const boardHeight = portrait ? Math.round(size*4/3) : size;
  const canvas = wx.createOffscreenCanvas({type:'2d',width:size,height:boardHeight});
  if (!canvas.toDataURL) return;
  const ctx = canvas.getContext('2d');
  const sources = await Promise.all(images.map(src=>new Promise((resolve,reject)=>{
    const img = canvas.createImage();
    img.onload = ()=>resolve(img);
    img.onerror = reject;
    img.src = src;
  })));
  ctx.fillStyle = background && background!=='transparent' ? background : '#ffffff';
  ctx.fillRect(0,0,size,boardHeight);
  for (const [i,piece] of pieces.entries()) {
    const img = sources[i], box = size * piece.size / 100;
    const height = boardHeight * piece.size / 100 * (piece.heightRatio || 1);
    const ratio = Math.min(box/img.width,height/img.height);
    const w = img.width*ratio, h = img.height*ratio;
    drawLookPiece(ctx,img,piece,size*piece.x/100+(box-w)/2,boardHeight*piece.y/100+(height-h)/2,w,h);
  }
  const board = canvas.toDataURL('image/jpeg',0.9);
  return /^data:image\/(jpeg|png);base64,/.test(board) ? board : undefined;
}

module.exports = {
  openFittingSettings() { this.openFitting('settings'); },
  openFitting(panel) {
    const pieces = this.data.canvasItems.slice().sort((a,b)=>a.z-b.z);
    const owner = api.cachedUser();
    const savedModel = wx.getStorageSync(modelPreferenceKey(owner));
    const model = modelOptions.includes(savedModel) ? savedModel : 'custom';
    const photo = customModel.savedPhoto(owner);
    const signature = JSON.stringify([this.data.portraitBoard,this.data.boardColor,this.data.outfitOccasion,pieces.map(p=>[p.id,p.editorImage||p.image,p.x,p.y,p.size,p.heightRatio || 1,p.z,p.angle || 0,!!p.flipped])]);
    if (signature !== this.fittingSignature || owner !== this.fittingPhotoOwner || photo !== this.data.fittingPersonPhoto || model !== this.data.fittingModel) {
      this.fittingPhotoOwner = owner;
      this.fittingSignature = signature;
      this.fittingRun = null;
      this.pendingFitting = null;
      this.setData({fittingModel:model,fittingPersonPhoto:photo,fittingResult:null,fittingBusy:false,fittingError:''});
    }
    if (panel === 'settings') {
      this.setData({sheet:'fitting', fittingResult:null});
      return;
    }
    const {tryOnId, fittingResult, fittingBusy} = this.data;
    this.setData({
      sheet:'fitting',
      ...(!fittingResult && tryOnId && !fittingBusy && !this.pendingFitting ? {fittingResult:{id:tryOnId}} : {})
    });
  },
  fittingModelChange(e) {
    const model = e.currentTarget.dataset.model;
    if (this.data.fittingBusy || model === this.data.fittingModel || !modelOptions.includes(model)) return;
    this.fittingPhotoPicker = null;
    this.pendingFitting=null;
    this.setData({fittingModel:model,fittingResult:null,fittingError:''});
    try {
      wx.setStorageSync(modelPreferenceKey(api.cachedUser()), model);
    } catch {
      wx.showToast({title:'本次已选中，未能记住此选项',icon:'none'});
    }
  },
  openFittingPortraits() {
    if (this.data.fittingBusy || this.awaitingPortrait) return;
    this.awaitingPortrait = true;
    wx.navigateTo({
      url: navigation.wardrobePage + '?picker=portrait',
      fail: () => {
        this.awaitingPortrait = false;
        wx.showToast({title:'无法打开人物照管理',icon:'none'});
      }
    });
  },
  async chooseFittingPhoto() {
    if (this.data.fittingBusy || this.fittingPhotoPicker) return;
    const picker = {};
    this.fittingPhotoPicker = picker;
    let copy;
    try {
      const owner = api.cachedUser() || (await api.session()).userId;
      if (this.fittingPhotoPicker !== picker) return;
      const file = await new Promise((resolve,reject) => wx.chooseMedia({
        count:1, mediaType:['image'], sourceType:['album'], success:resolve, fail:reject
      }));
      if (this.fittingPhotoPicker !== picker || this.data.sheet !== 'fitting') return;
      const photo=file.tempFiles?.[0];
      copy = await customModel.copyPhoto(photo?.tempFilePath,photo?.size);
      if (this.fittingPhotoPicker !== picker || this.data.sheet !== 'fitting' || owner !== api.cachedUser()) return;
      customModel.replacePhoto(owner, copy);
      this.fittingPhotoOwner = owner;
      this.pendingFitting = null;
      this.setData({fittingPersonPhoto:copy, fittingResult:null, fittingError:''});
      copy = null;
    } catch (error) {
      if (this.fittingPhotoPicker === picker && !/cancel/i.test(error.errMsg || '')) {
        this.setData({fittingError:customModel.photoError(error)});
      }
    } finally {
      if (copy) customModel.discard(copy);
      if (this.fittingPhotoPicker === picker) this.fittingPhotoPicker = null;
    }
  },
  removeFittingPhoto() {
    if (this.data.fittingBusy) return;
    this.fittingPhotoPicker = null;
    try {
      if (this.fittingPhotoOwner && this.fittingPhotoOwner === api.cachedUser()) customModel.replacePhoto(this.fittingPhotoOwner, '');
    } catch {
      this.setData({fittingError:'自定义模特移除失败，请重试'});
      return;
    }
    this.pendingFitting = null;
    this.setData({fittingPersonPhoto:'', fittingResult:null, fittingError:''});
  },
  async importFittingBoard() {
    if (this.data.fittingBusy || this.importingBoard) return;
    if (this.data.selected.length >= 8) return wx.showToast({title:'最多选择 8 件单品',icon:'none'});
    this.importingBoard = true;
    try {
      const file = await new Promise((resolve,reject)=>wx.chooseMedia({count:1,mediaType:['image'],sourceType:['album'],success:resolve,fail:reject}));
      const image = file.tempFiles[0].tempFilePath;
      const pieces = this.data.canvasItems;
      const item = {id:'board-'+Date.now()+'-'+Math.random().toString(36).slice(2),image,importedBoard:true,title:'搭配参考图',price:0};
      const layer = {...item,x:0,y:0,size:pieces.length ? 40 : 100,z:Math.max(0,...pieces.map(p=>p.z))+1};
      this.setData({selected:this.data.selected.concat(item),canvasItems:addTemplatePiece(pieces, layer, this.data.layout),activeItem:item.id,tryOnId:'',tryOnPieceIds:[]});
      this.openFitting();
    } catch (error) {
      if (!/cancel/i.test(error.errMsg || '')) this.setData({fittingError:error.message || '搭配图读取失败，请重新选择'});
    } finally {this.importingBoard=false;}
  },
  async generateFitting() {
    if (this.data.fittingBusy || this.importingBoard || this.fittingPhotoPicker) return;
    const {fittingPersonPhoto, fittingModel = 'auto'} = this.data;
    if (fittingModel === 'custom' && !fittingPersonPhoto) return this.setData({fittingError:'请选择模特照片'});
    const pieces = this.data.canvasItems.slice().sort((a,b)=>a.z-b.z);
    if (!pieces.length) return this.setData({fittingError:'请添加单品或上传搭配图'});
    const run = {};
    this.fittingRun = run;
    this.setData({fittingBusy:true,fittingError:'',fittingResult:null});
    try {
      const owner = (await api.session()).userId;
      if (fittingModel === 'custom' && owner !== this.fittingPhotoOwner) throw Error('登录账号已更改，请重新打开试穿面板');
      if (!this.pendingFitting || this.pendingFitting.owner !== owner) {
        const images = await Promise.all(pieces.map(piece=>sourceImage(piece.editorImage || piece.image)));
        const board = await renderBoard(pieces,images,this.data.portraitBoard,this.data.boardColor).catch(()=>undefined);
        const items = pieces.map((piece,index)=>({
          imageIndex:index, name:String(piece.title || piece.name || '').slice(0,100),
          category:String(piece.category || '').slice(0,60), subcategory:String(piece.subcategory || '').slice(0,60)
        })).filter(item=>item.name || item.category || item.subcategory);
        const input = {model:fittingModel,images};
        if (items.length) input.items=items;
        if(this.data.studioEditor && [...fittingScenes,...outfitOccasions].includes(this.data.outfitOccasion))input.scene=this.data.outfitOccasion;
        if (fittingModel === 'custom') input.personPhoto = await sourceImage(fittingPersonPhoto);
        const detailLength = images.reduce((length,src)=>length+src.length, input.personPhoto?.length || 0);
        const limit = 31*1024*1024;
        if (board && detailLength + board.length <= limit) input.board = board;
        else if (detailLength > limit) {
          if (!board) throw Error('参考图总大小过大，请减少搭配图后重试');
          input.images = [board];
          if (items.length) input.items = items.map(item=>({...item,imageIndex:0}));
        }
        if (this.fittingRun !== run) return;
        const {id} = await api.call('/wardrobe/try-on','POST',input,owner);
        if (this.fittingRun !== run) return;
        this.pendingFitting={id,owner};
      }
      const {id} = this.pendingFitting;
      while (this.fittingRun === run) {
        await new Promise(resolve=>setTimeout(resolve,2000));
        if (this.fittingRun !== run) return;
        const status = await api.call('/wardrobe/try-on/'+id,'GET',undefined,owner);
        if (this.fittingRun !== run) return;
        if (status.status==='failed') {
          this.pendingFitting=null;
          throw Error(status.error);
        }
        if (status.status==='completed') {
          if(this.data.studioEditor){
            await api.call('/wardrobe/try-on/'+id+'/attach','POST',{},owner);
            if(this.fittingRun!==run || api.cachedUser()!==owner)return;
            const savedPieces=await require('../../utils/personal-outfit').retainImportedBoards(pieces);
            if(this.fittingRun!==run || api.cachedUser()!==owner)return;
            const layers=savedPieces.map(p=>({id:p.id,itemId:p.garmentId || '',productId:p.garmentId?'':p.id,title:p.title,image:p.editorImage || p.image,angle:Number(p.angle) || 0, flipped:Boolean(p.flipped),x:p.x,y:p.y,width:p.size,height:p.size*(p.heightRatio || 1)}));
            wardrobe.update(s=>{
              s.fittings=[{id,portraitBoard:!!this.data.portraitBoard,background:this.data.boardColor,occasion:this.data.outfitOccasion || '',title:this.data.outfitTitle || 'AI 试穿',createdAt:Date.now(),layers},...(s.fittings || []).filter(row=>row.id!==id)];
              const look=s.looks.find(l=>l.id===this.data.remakeLookId);
              if(look){look.tryOnId=id;look.tryOnPieceIds=pieces.map(p=>p.id);}
            });
            this.setData({
              tryOnId:id,
              tryOnPieceIds:pieces.map(p=>p.id),
              ...(this.data.view === 'editor' ? {showLookFitting:true} : {}),
              ...(this.data.sheet === 'fitting' ? {sheet:''} : {}),
            });
          }
          this.pendingFitting=null;
          this.setData({fittingResult:{id,image:status.image,owner,pieceIds:pieces.map(p=>p.id)}});
          if(this.data.studioEditor && this.entry?.fitting)this.triggerEvent('resultready',{id});
          break;
        }
      }
    } catch (error) {
      if (this.fittingRun === run) {
        if (error.status===404) this.pendingFitting=null;
        this.setData({fittingError:this.pendingFitting ? '暂时无法查询试穿图，再点一次可继续查看同一张图' : error.message || '图片读取失败，请重新选择单品'});
      }
    } finally {
      if (this.fittingRun === run) this.setData({fittingBusy:false});
    }
  },
  async attachFitting() {
    const result = this.data.fittingResult;
    if (!result || this.data.fittingBusy) return;
    if (result.id === this.data.tryOnId) return this.closeSheet();
    this.setData({fittingBusy:true,fittingError:''});
    try {
      await api.call('/wardrobe/try-on/'+result.id+'/attach','POST',{},result.owner);
      if (this.data.fittingResult?.id !== result.id || !result.pieceIds.every(id=>this.data.canvasItems.some(p=>p.id===id))) return;
      this.setData({tryOnId:result.id,tryOnPieceIds:result.pieceIds,sheet:''});
    } catch (error) {this.setData({fittingError:error.message || '试穿图保存失败，请重试'});}
    finally {this.setData({fittingBusy:false});}
  },
  changeFitting(){this.setData({fittingResult:null,fittingError:''});},
  onUnload(){this.fittingRun=null;this.fittingPhotoPicker=null;}
};
