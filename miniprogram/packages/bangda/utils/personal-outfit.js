const wardrobe = require('../../../shared/closet-store');

// Keep saved catalog previews available when only the wardrobe subpackage is loaded.
async function wardrobeImage(src) {
  if (!src.startsWith('/packages/bangda/assets/')) return src;
  const fs = wx.getFileSystemManager();
  const dest = wx.env.USER_DATA_PATH + '/wardrobe-catalog-' + src.split('/').pop();
  try { fs.accessSync(dest); return dest; } catch {}
  const info = await new Promise((resolve, reject) => wx.getImageInfo({ src, success: resolve, fail: reject }));
  await new Promise((resolve, reject) => fs.copyFile({ srcPath: info.path, destPath: dest, success: resolve, fail: reject }));
  return dest;
}

async function savePersonalOutfit(outfit, album, remakeLookId) {
  const pieces = outfit.items?.length ? outfit.items : [{ image: outfit.image, x: 0, y: 0, size: 100, z: 1 }];
  const ordered = pieces.slice().sort((a, b) => a.z - b.z);
  const layers = await Promise.all(ordered.map(async piece => ({
    id: wardrobe.uid(), itemId: piece.garmentId || '', productId: piece.garmentId ? '' : piece.id || '',
    image: await wardrobeImage(piece.editorImage || piece.image), title:piece.title || outfit.title, category:piece.category || '', subcategory:piece.subcategory || '', price:piece.price || 0,
    angle:Number(piece.angle) || 0, flipped:Boolean(piece.flipped), x: piece.x, y: piece.y, width: piece.size, height: piece.size * (piece.heightRatio || 1)
  })));
  if (outfit.id && wardrobe.read().looks.some(look => look.sourceOutfitId === outfit.id)) return;
  return wardrobe.saveLook({ name: outfit.title, caption: outfit.description || '', occasion: outfit.occasion || '日常',
    ...(outfit.tryOnId || remakeLookId ? {tryOnId:outfit.tryOnId || '',tryOnPieceIds:outfit.tryOnPieceIds || []} : {}),
    ...(!remakeLookId ? {sourceOutfitId:outfit.id || ''} : {}),
    seasons:outfit.seasons || [], editor:'bangda', portraitBoard:!!outfit.portraitBoard, background: outfit.background || '#ffffff', layers }, album, remakeLookId);
}
// Promote an album pick from temporary storage only when its outfit is explicitly saved.
async function retainImportedBoards(pieces) {
  return Promise.all(pieces.map(async piece => {
    if (!piece.importedBoard) return piece;
    const info = await new Promise((resolve,reject)=>wx.getImageInfo({src:piece.image,success:resolve,fail:reject}));
    const fs = wx.getFileSystemManager();
    const id = piece.id.replace(/[^a-z0-9-]/gi,'');
    const ext = /^[a-z0-9]+$/i.test(info.type) ? info.type : 'jpg';
    const dest = wx.env.USER_DATA_PATH + '/outfit-' + id + '.' + ext;
    try { fs.accessSync(dest); } catch {
      await new Promise((resolve,reject)=>fs.copyFile({srcPath:info.path || piece.image,destPath:dest,success:resolve,fail:reject}));
    }
    return {...piece,importedBoard:false,image:dest};
  }));
}
module.exports = { savePersonalOutfit, retainImportedBoards };
