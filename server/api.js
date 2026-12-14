const {userData}=require('./user-data');
const {openDatabase,digest,secret}=require('./database');
const {ApiError,request}=require('./contract');
const {analyze}=require('./providers/deepseek');
function createApi(config,model,database=openDatabase(config.databaseFile||':memory:')){
 const faceStyleModel=model ? undefined : require('./providers/openai-face-style').analyzeFaceStyle;
 const jobs=require('./analysis/jobs').createJobs(model||analyze,config,undefined,undefined,(owner,report)=>database.saveReport(owner,report),faceStyleModel);
 const ageInProgress=new Set();
 const {generateTryOn}=require('./providers/openai-try-on');
 const fittings=require('./wardrobe/try-on').tryOnJobs(database,input=>generateTryOn(input,config.openAIImage || {}));
 const productPhotos=require('./wardrobe/product-photo').productPhotoJobs({...config.openAIImage,vision:{baseUrl:config.baseUrl,apiKey:config.apiKey,model:config.model}});
 const send=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
 async function body(req,maxBytes=12*1024*1024){let size=0,parts=[];for await(const chunk of req){size+=chunk.length;if(size>maxBytes)throw new ApiError('TOO_LARGE','照片过大',413);parts.push(chunk);}try{return JSON.parse(Buffer.concat(parts).toString());}catch{throw new ApiError('INVALID_JSON','请求格式错误');}}
 return async(req,res)=>{const pathname=new URL(req.url,'http://localhost').pathname;if(!pathname.startsWith('/api/'))return false;
 try{
  const host=req.headers.host||'';const origin=req.headers.origin;
  if(origin&&new URL(origin).host!==host)throw new ApiError('FORBIDDEN','不允许跨站请求',403);
  if(await require('./styling/style-images').serveStyleImage(req,res,pathname))return true;
  if(await require('./wardrobe/reference-routes').serve(req,res,pathname,config,database.references,body,send,database.products))return true;
  if(pathname==='/api/capabilities'&&req.method==='GET'){send(res,200,{ready:Boolean(config.apiKey&&(!faceStyleModel||config.openAIVision?.apiKey)&&(config.faceMock?.enabled||(config.faceApiKey&&config.faceApiSecret))),model:config.model,faceMode:config.faceMock?.enabled?'mock':'live'});return true;}
  if(pathname==='/api/session'&&req.method==='POST'){
   const data=await body(req);
   if(!data||typeof data!=='object'||Array.isArray(data))throw new ApiError('INVALID_DATA','登录参数不正确');
   let identity,devKey;
   if(config.production){
    if(typeof data.code!=='string'||data.code.length>256)throw new ApiError('LOGIN_REQUIRED','请重新登录',401);
    const url=new URL('https://api.weixin.qq.com/sns/jscode2session');url.search=new URLSearchParams({appid:config.appId,secret:config.appSecret,js_code:data.code,grant_type:'authorization_code'});
    const response=await fetch(url,{signal:AbortSignal.timeout(10000)});const auth=await response.json();if(!auth.openid)throw new ApiError('LOGIN_FAILED','微信登录失败，请重试',401);
    identity='wechat:'+config.appId+':'+auth.openid;
   }else if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)||! /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host))throw new ApiError('LOCAL_ONLY','开发模式仅允许本机访问',403);
   if(!config.production){
    if(data.devKey!==undefined&&!/^[a-f0-9]{64}$/.test(data.devKey))throw new ApiError('INVALID_KEY','开发身份无效');
    devKey=data.devKey||secret();identity='local:'+digest(devKey);
   }
   send(res,200,{...database.login(identity),devKey});return true;
  }
  // Image components use an unguessable, per-picture read-only URL.
  const photoPath = pathname.match(/^\/api\/wardrobe\/photos\/([0-9a-f]{64})$/);
  if (photoPath && req.method === 'GET') {
    const photo = database.photo(photoPath[1]);
    if (!photo) throw new ApiError('NOT_FOUND','图片不存在',404);
    res.writeHead(200,{'Content-Type':photo.mime,'Cache-Control':'private, max-age=86400','X-Content-Type-Options':'nosniff'});
    res.end(photo.bytes);
    return true;
  }
  const catalogImage=pathname.match(/^\/api\/catalog-images\/([\w-]+)\/(thumb|photo)$/);
  if(catalogImage && req.method==='GET'){require('./wardrobe/product-routes').picture(res,database.products.image(catalogImage[1],catalogImage[2]));return true;}
  const token=(req.headers.authorization||'').replace(/^Bearer /,'');
  const session=database.session(token);if(!session)throw new ApiError('LOGIN_REQUIRED','会话已过期，请重试',401);
  const userId=session.userId;
  if(require('./wardrobe/product-routes').publicData(req,res,pathname,database.products,userId,database,send))return true;
  if(pathname==='/api/outfit-recommendations' && req.method==='POST'){
    const input=await body(req,1024*1024);
    if(!Array.isArray(input?.items) || input.items.length>5000)throw new ApiError('INVALID_ITEMS','衣橱数据无效');
    const cards=require('./wardrobe/reference-library').recommendations(database.references.list(true),input.items,Array.isArray(input.recent)?input.recent.slice(0,160):[]);
    send(res,200,{cards});return true;
  }
  if (pathname === '/api/wardrobe/photos' && req.method === 'POST') {
    const input = await body(req,24*1024*1024);
    const match = typeof input?.image === 'string' && /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(input.image);
    if (!match) throw new ApiError('INVALID_IMAGE','请选择 JPEG、PNG 或 WebP 图片');
    const bytes = Buffer.from(match[2],'base64');
    const type = bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')) ? 'png'
      : bytes.subarray(0,3).equals(Buffer.from('ffd8ff','hex')) ? 'jpeg'
      : bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP' ? 'webp' : '';
    if (!type || type!==match[1] || bytes.toString('base64')!==match[2]) throw new ApiError('INVALID_IMAGE','图片格式无效');
    send(res,200,database.savePhoto(userId,'image/'+type,bytes));
    return true;
  }
  if(pathname==='/api/wardrobe/product-photos' && req.method==='POST'){
   send(res,202,productPhotos.create(userId,await body(req)));return true;
  }
  const productPhoto=pathname.match(/^\/api\/wardrobe\/product-photos\/([a-f0-9-]{36})$/);
  if(productPhoto && req.method==='GET'){send(res,200,productPhotos.read(userId,productPhoto[1]));return true;}
  if (pathname.startsWith('/api/wardrobe/places') && req.method==='GET') {
    const geo=require('./wardrobe/weather'), params=new URL(req.url,'http://localhost').searchParams;
    if(pathname==='/api/wardrobe/places/nearest' && params.has('lat') && params.has('lon')) {send(res,200,geo.nearest(Number(params.get('lat')),Number(params.get('lon'))));return true;}
    if(pathname==='/api/wardrobe/places'){send(res,200,geo.citySearch(params));return true;}
  }
  if(pathname==='/api/wardrobe/weather' && req.method==='GET'){send(res,200,await require('./wardrobe/weather').weather(new URL(req.url,'http://localhost').searchParams));return true;}
  if(pathname==='/api/wardrobe/rewards' && req.method==='GET'){send(res,200,database.rewards(userId));return true;}
  if(pathname==='/api/wardrobe/rewards' && req.method==='POST'){send(res,200,database.rewardAction(userId,await body(req,4096)));return true;}
  if(pathname==='/api/wardrobe/stylist' && req.method==='POST'){
    const input=await body(req,128*1024);
    let context;
    if(input?.mode==='picker'){
      const location=new URLSearchParams();
      if(input.placeId) location.set('id',String(input.placeId).slice(0,100));
      else if(input.city) location.set('city',String(input.city).slice(0,80));
      const weather=location.size ? await require('./wardrobe/weather').weather(location).catch(()=>null) : null;
      const latest=database.listReports(userId)[0];
      const analysis=latest && database.report(userId,latest.id).analysis;
      context={weather,analysis:analysis ? {style:analysis.style?.keywords,colors:analysis.color?.palette?.map(c=>c.name),fit:analysis.body?.recommendations} : null};
    }
    send(res,200,await require('./wardrobe/stylist').suggest(input,config,fetch,context));
    return true;
  }
  if(pathname==='/api/wardrobe/try-on'&&req.method==='POST'){
   send(res,202,fittings.create(userId,await body(req,32*1024*1024)));return true;
  }
  const fitting=pathname.match(/^\/api\/wardrobe\/try-on\/([a-f0-9-]{36})(\/attach)?$/);
  if(fitting&&!fitting[2]&&req.method==='GET'){send(res,200,fittings.state(userId,fitting[1]));return true;}
  if(fitting&&fitting[2]&&req.method==='POST'){send(res,200,fittings.attach(userId,fitting[1]));return true;}
  const accountData=await userData({database,userId,pathname,method:req.method,readBody:()=>body(req)});
  if(accountData!==undefined){send(res,200,accountData);return true;}
  if(pathname==='/api/wardrobe/cutout'&&req.method==='POST'){
   send(res,200,await require('./wardrobe/cutout').cutout(await body(req)));return true;
  }
  if(pathname==='/api/wardrobe/recognize'&&req.method==='POST'){
   send(res,200,await require('./wardrobe/recognize').recognize(await body(req),config));return true;
  }
  if(pathname==='/api/face-age'&&req.method==='POST'){
   const data=await body(req);if(data.consent!==true)throw new ApiError('CONSENT_REQUIRED','请先同意照片分析',400);
   if(ageInProgress.has(userId)||!database.reserveAge(session.tokenHash))throw new ApiError('BUSY','请求较多，请稍后重试',429);
   ageInProgress.add(userId);
   try{send(res,200,await require('./providers/face-age').detectAge(data.face,config));}finally{ageInProgress.delete(userId);}return true;
  }
  if(pathname==='/api/analysis-jobs'&&req.method==='POST'){const data=await body(req);send(res,202,jobs.create(request(data),userId,data.requestId));return true;}
  const jobMatch=pathname.match(/^\/api\/analysis-jobs\/([-a-f0-9]+)$/);
  if(jobMatch&&['GET','DELETE'].includes(req.method)){send(res,200,req.method==='GET'?jobs.read(jobMatch[1],userId):jobs.cancel(jobMatch[1],userId));return true;}
  if(pathname==='/api/analyze'&&req.method==='POST')throw new ApiError('UPGRADE_REQUIRED','Use /api/analysis-jobs',410);
  throw new ApiError('NOT_FOUND','Not found',404);
 }catch(error){if(!res.destroyed)send(res,error instanceof ApiError?error.status:500,{error:{code:error.code||'SERVER_ERROR',message:error instanceof ApiError?error.message:'分析服务暂时不可用，请稍后重试'}});}
 return true;
 };
}
module.exports={createApi};
