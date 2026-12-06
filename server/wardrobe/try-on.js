const {fittingScenes,outfitOccasions} = require('../../miniprogram/shared/outfit-scenes');
const { randomUUID } = require('node:crypto');
const { image, ApiError } = require('../contract');

function tryOnJobs(database, run) {
  const jobs = new Map();
  let busy = false;
  const expiry = 30 * 60000;
  function purge() {
    for (const [id, job] of jobs) if (job.status !== 'running' && Date.now() - job.created > expiry) jobs.delete(id);
  }
  const cleanup = setInterval(purge, 60000);
  cleanup.unref();
  function state(owner, id) {
    const job = jobs.get(id);
    if (job?.owner === owner) return {status:job.status, image:job.image, error:job.error};
    const jpeg = database.tryOnImage(owner, id);
    if (jpeg) return {status:'completed', image:'data:image/jpeg;base64,' + Buffer.from(jpeg).toString('base64')};
    throw new ApiError('NOT_FOUND', '试穿图不存在或已过期，请重新生成', 404);
  }
  return {
    create(owner, body) {
      const model = body?.model ?? 'auto';
      if (!['male','female','auto','custom'].includes(model)) throw new ApiError('INVALID_TRYON', '模特类型无效');
      if (model === 'custom' && !body.personPhoto) throw new ApiError('INVALID_TRYON', '请选择本人照片');
      if (model !== 'custom' && body?.personPhoto) throw new ApiError('INVALID_TRYON', '本人照片仅用于自定义模特');
      // Older clients submit the top and bottom as named fields.
      const photos = body?.images ?? [body?.tops, body?.bottoms].filter(Boolean);
      if (!Array.isArray(photos) || photos.length < 1 || photos.length > 15)
        throw new ApiError('INVALID_TRYON', '请提供至少一件单品或一张搭配图，最多 15 张参考图');
      if (busy) throw new ApiError('BUSY', '试穿服务正在使用中，请稍后再试', 429);
      const input = {model, images:photos.map(image)};
      if (body.items !== undefined) {
        if (!Array.isArray(body.items) || body.items.length>15 || body.items.some(item=>
          !Number.isInteger(item?.imageIndex) || item.imageIndex<0 || item.imageIndex>=photos.length ||
          [item.name,item.category,item.subcategory].some(value=>typeof value!=='string' || value.length>100)))
          throw new ApiError('INVALID_TRYON','试穿单品与参考图不匹配，请重新选择');
        input.items=body.items.map(({imageIndex,name,category,subcategory})=>({imageIndex,name,category,subcategory}));
      }
      if ([...fittingScenes,...outfitOccasions].includes(body.scene)) input.scene=body.scene;
      if (model === 'custom') input.personPhoto = image(body.personPhoto);
      // Keep all individual garments when a portrait takes the last reference slot.
      if (body.board && !(input.personPhoto && photos.length === 15)) input.board = image(body.board);
      const id = randomUUID();
      const job = {owner, created:Date.now(), status:'running'};
      const work = run(input);
      jobs.set(id, job);
      busy = true;
      work.then(result => {job.image=result; job.status='completed';})
        .catch(error => {job.error=error instanceof ApiError ? error.message : '试穿失败，请重试'; job.status='failed';})
        .finally(() => {busy=false;});
      return {id, status:'running'};
    },
    state,
    attach(owner, id) {
      const result = state(owner, id);
      if (result.status !== 'completed') throw new ApiError('NOT_READY', '试穿图尚未生成');
      database.saveTryOn(owner, id, Buffer.from(result.image.split(',')[1], 'base64'));
      return {id};
    }
  };
}

module.exports = { tryOnJobs };
