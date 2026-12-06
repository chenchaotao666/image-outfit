const {randomUUID} = require('node:crypto');
const {ApiError, image} = require('../contract');
const {validBox,validOutlines} = require('./outlines');
const {prepare} = require('../providers/provider-image');
const {editImage} = require('../providers/openai-try-on');

async function generateProductPhoto(source, target, settings, edit = editImage, verify = verifyProductPhoto) {
  let reference = source;
  if (target.garmentBox || target.outlines) {
    const crop = await prepare(source, AbortSignal.timeout(15000), {box:target.garmentBox,outlines:target.outlines,excludeOutlines:target.excludeOutlines,maxSize:1024});
    reference = crop.face;
  }
  const prompt = [
    'Create ONE square e-commerce product photograph of the specified wardrobe item from image 1.',
    'Target (name, category, color): ' + JSON.stringify(target.description) + '.',
    'Isolate only the requested layer. For an open cardigan keep the opening empty, and for an inner top exclude the cardigan entirely.',
    'Reconstruct occluded parts conservatively, following visible cut, material, color, pattern, fastenings and hem. Do not invent prints, branding or embellishments.',
    'Show the whole target centered with a small even margin on pure white.',
    target.footwear ? 'Show only the matching footwear pair in three-quarter product view.' : 'Remove all shoes and boots, including those beside or beneath a hem. Show only the named item.',
    'No person, skin, mannequin, hanger, other garments, props, captions, collage or borders.'
  ].join(' ');
  for(let attempt=0;attempt<2;attempt++){
    const result=await edit([reference],prompt+(attempt?' The previous output failed inspection. Isolate the specified product completely.':''),'1024x1024',settings);
    if(await verify(result,target,settings.vision))return result;
  }
  throw new ApiError('PRODUCT_CONTENT','展示图未通过单品检查，请重新生成',422);
}

async function verifyProductPhoto(result,target,vision){
  const response=await fetch(vision.baseUrl+'/chat/completions',{
    method:'POST',headers:{Authorization:'Bearer '+vision.apiKey,'Content-Type':'application/json'},
    signal:AbortSignal.timeout(60000),redirect:'error',
    body:JSON.stringify({model:vision.model,temperature:0,thinking:{type:'disabled'},response_format:{type:'json_object'},
      messages:[{role:'system',content:'Inspect the actual product photo. List every separate product visible, including small objects in corners and beside the target. Return JSON with extraProducts (array of names of any non-target products) and valid (boolean). Set valid to true only if it shows the named product alone, with no other apparel, footwear, bag, person or accessory. Count a matching shoe pair as one product when footwear is requested. Integral buttons, belts and decorations are allowed. Return {"valid":false} for a wrong, missing or extra product.'},
        {role:'user',content:[{type:'text',text:JSON.stringify(target.description)},{type:'image_url',image_url:{url:result}}]}]})
  });
  if(!response.ok)throw new ApiError('PRODUCT_CHECK_FAILED','展示图检查暂时不可用，请重试',502);
  const verdict=JSON.parse((await response.json()).choices[0].message.content);
  if(typeof verdict.valid!=='boolean' || !Array.isArray(verdict.extraProducts))throw new ApiError('PRODUCT_CHECK_FAILED','未能校验展示图，请重试',502);
  return verdict.valid && verdict.extraProducts.length===0;
}

// Image edits can outlast a mini-program request. Poll a small owner-scoped job.
function productPhotoJobs(settings, generate = generateProductPhoto) {
  const jobs = new Map();
  const ttl = 20 * 60000;
  function cleanup() {
    for (const [id, job] of jobs) if (job.finished && Date.now()-job.finished > ttl) jobs.delete(id);
  }
  const timer = setInterval(cleanup, 60000);
  timer.unref();
  function create(owner, data) {
    cleanup();
    if (!settings.apiKey) throw new ApiError('NOT_CONFIGURED','请配置服务端图像生成密钥',503);
    const key = data?.requestId;
    if (typeof key !== 'string' || !/^[a-zA-Z0-9_-]{6,100}$/.test(key)) throw new ApiError('INVALID_KEY','无效的单品任务编号');
    const existing = [...jobs.values()].find(j=>j.owner===owner && j.key===key);
    if (existing) return {id:existing.id};
    const source = image(data.image);
    const item = data.item || {};
    if (typeof item.label!=='string' || !item.label.trim() || item.label.length>100) throw new ApiError('INVALID_ITEM','缺少目标衣物名称');
    const description = [item.label,item.category,item.subcategory,item.color].filter(v=>typeof v==='string' && v.length<=100);
    if (item.garmentBox && !validBox(item.garmentBox)) throw new ApiError('INVALID_ITEM','衣物位置无效');
    const active = [...jobs.values()].filter(j=>!j.finished);
    if (active.filter(j=>j.owner===owner).length>=6 || active.length>=8 || jobs.size>=100) throw new ApiError('BUSY','展示图正在生成，请稍后重试',429);
    const job = {id:randomUUID(),owner,key,status:'running'};
    jobs.set(job.id,job);
    const footwear=['鞋','鞋子'].includes(item.category) || (!item.category && /鞋|靴/.test(item.label));
    const outlines=validOutlines(item.outlines)?item.outlines:undefined;
    const excludeOutlines=!footwear && validOutlines(item.excludeOutlines)?item.excludeOutlines:undefined;
    Promise.resolve().then(()=>generate(source,{description,footwear,garmentBox:item.garmentBox,outlines,excludeOutlines},settings)).then(result=>{
      Object.assign(job,{status:'done',image:result});
    }).catch(error=>{
      Object.assign(job,{status:'failed',error:error instanceof ApiError ? error.message : '单品展示图生成失败'});
    }).finally(()=>{job.finished=Date.now();});
    return {id:job.id};
  }
  function read(owner,id) {
    const job=jobs.get(id);
    if (!job || job.owner!==owner) throw new ApiError('NOT_FOUND','展示图任务已过期',404);
    return {status:job.status,image:job.image,error:job.error};
  }
  return {create,read};
}
module.exports = {productPhotoJobs,generateProductPhoto};
