const account = require('./account-api');

const cache = new Map();
const pending = new Map();
const maxCharacters = 3 * 1024 * 1024;
let owner, characters = 0;

function load(id) {
  const user = account.cachedUser();
  if (owner !== user) {
    owner = user;
    characters = 0;
    cache.clear();
    pending.clear();
  }
  if (cache.has(id)) {
    const image = cache.get(id);
    cache.delete(id);
    cache.set(id,image);
    return Promise.resolve(image);
  }
  if (pending.has(id)) return pending.get(id);
  const request = account.call('/wardrobe/try-on/'+id,'GET',undefined,user || undefined).then(result=>{
    if (pending.get(id)!==request || account.cachedUser()!==user) throw Error('账号已切换');
    const image=result.image;
    if (!image) throw Error('试穿图尚未就绪');
    if (image.length<=maxCharacters) {
      while (cache.size && characters+image.length>maxCharacters) {
        const oldest=cache.keys().next().value;
        characters-=cache.get(oldest).length;
        cache.delete(oldest);
      }
      cache.set(id,image);
      characters+=image.length;
    }
    return image;
  }).finally(()=>{if(pending.get(id)===request)pending.delete(id);});
  pending.set(id,request);
  return request;
}

module.exports={load};
