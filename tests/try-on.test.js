const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tryOnJobs } = require('../server/wardrobe/try-on');
const { openDatabase } = require('../server/database');

test('a two-piece fitting is private, limited to one inference at a time, and saved only on attachment', async t => {
  const db = openDatabase(':memory:');
  t.after(()=>db.close());
  const owner = db.login('alice').userId;
  const other = db.login('bob').userId;
  const photo = 'data:image/jpeg;base64,'+fs.readFileSync(path.join(__dirname,'../config/mock/photos/male-full-body.jpg'),'base64');
  let finish;
  const service = tryOnJobs(db, input => {
    assert.deepEqual(input,{model:'male',images:[photo,photo]});
    return new Promise(resolve=>{finish=resolve;});
  });
  assert.throws(()=>service.create(owner,{model:'male'}),/至少一件/);
  const input = {model:'male',tops:photo,bottoms:photo};
  const {id} = service.create(owner,input);
  assert.throws(()=>service.create(other,input),/正在使用/);
  assert.throws(()=>service.state(other,id),/不存在/);
  assert.throws(()=>service.attach(owner,id),/尚未生成/);
  finish(photo);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(service.state(owner,id).image,photo);
  assert.equal(db.tryOnImage(owner,id),undefined);
  service.attach(owner,id);
  const reopened=tryOnJobs(db);
  assert.equal(reopened.state(owner,id).image,photo);
  assert.throws(()=>reopened.state(other,id),/不存在/);
});

test('custom try-on requires a separate portrait and sends it as the identity reference', async t => {
  const { generateTryOn } = require('../server/providers/openai-try-on');
  const photo = name => 'data:image/jpeg;base64,' + fs.readFileSync(path.join(__dirname,'../config/mock/photos/',name),'base64');
  const portrait = photo('male-face.jpg'), garment = photo('female-full-body.jpg'), board = photo('male-full-body.jpg');
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const owner = db.login('test').userId;
  let completed;
  const service = tryOnJobs(db, input => {
    completed = generateTryOn(input, {apiKey:'test', model:'test', quality:'high'}, async (_url, {body}) => {
      const files = body.getAll('image[]');
      const images = await Promise.all(files.map(async file => 'data:image/jpeg;base64,' + Buffer.from(await file.arrayBuffer()).toString('base64')));
      assert.deepEqual(images,[portrait,board,garment]);
      assert.match(body.get('prompt'), /Image 1 is the wearer identity reference only/);
      assert.match(body.get('prompt'), /Image 2 is an outfit overview/);
      assert.match(body.get('prompt'), /面试/);
      assert.match(body.get('prompt'), /Mandatory selected bag from reference image\(s\) 3/);
      return Response.json({data:[{b64_json:garment.split(',')[1]}]});
    });
    return completed;
  });
  assert.throws(() => service.create(owner,{model:'custom',images:[garment]}), /本人照片/);
  assert.throws(() => service.create(owner,{model:'custom',personPhoto:'invalid',images:[garment]}), /JPEG/);
  assert.throws(() => service.create(owner,{model:'custom',personPhoto:portrait,images:[]}), /至少一件/);
  assert.throws(() => service.create(owner,{model:'auto',personPhoto:portrait,images:[garment]}), /自定义模特/);
  const {id} = service.create(owner,{model:'custom',personPhoto:portrait,images:[garment],board,scene:'面试',items:[{imageIndex:0,name:'棕色单肩包',category:'包',subcategory:'单肩包'}]});
  await completed;
  service.attach(owner,id);
  assert.equal(Buffer.from(db.tryOnImage(owner,id)).toString('base64'),garment.split(',')[1]);
});

test('OpenAI image edits includes the collage first, all detail images, and returns a JPEG', async () => {
  const { generateTryOn } = require('../server/providers/openai-try-on');
  const jpeg = fs.readFileSync(path.join(__dirname,'../config/mock/photos/male-full-body.jpg'));
  const photo = 'data:image/jpeg;base64,' + jpeg.toString('base64');
  const input = {model:'auto',board:photo,images:Array(5).fill(photo)};
  const settings = {apiKey:'test-only',model:'gpt-image-2.5-sunburst',quality:'high'};
  const result = await generateTryOn(input,settings,async (url,options)=>{
    assert.equal(url,'https://api.openai.com/v1/images/edits');
    assert.equal(options.headers.Authorization,'Bearer test-only');
    assert.equal(options.body.get('model'),settings.model);
    assert.equal(options.body.get('output_format'),'jpeg');
    assert.equal(options.body.get('size'),'1024x1536');
    assert.equal(options.body.getAll('image[]').length,6);
    assert.deepEqual(Buffer.from(await options.body.getAll('image[]')[0].arrayBuffer()),jpeg);
    return Response.json({data:[{b64_json:jpeg.toString('base64')}]});
  });
  assert.equal(result,photo);
  await assert.rejects(generateTryOn(input,{},()=>assert.fail('unexpected network call')),/OPENAI_API_KEY/);
  await assert.rejects(generateTryOn(input,settings,async()=>Response.json({error:{code:'insufficient_quota'}},{status:429})),/额度/);
});

test('image edits recover from a failed TLS handshake and avoid replaying an interrupted upload',async()=>{
  const {editImage}=require('../server/providers/openai-try-on');
  const photo=fs.readFileSync(path.join(__dirname,'../config/mock/photos/male-full-body.jpg')).toString('base64');
  const send=req=>editImage(['data:image/jpeg;base64,'+photo],'test','1024x1536',{apiKey:'test',model:'test',quality:'low'},req);
  const reset=message=>new TypeError('fetch failed',{cause:Object.assign(Error(message),{code:'ECONNRESET'})});
  let attempts=0;
  await send(async()=>{
    if (++attempts===1) throw reset('Client network socket disconnected before secure TLS connection was established');
    return Response.json({data:[{b64_json:photo}]});
  });
  assert.equal(attempts,2);
  attempts=0;
  await assert.rejects(send(async()=>{attempts++;throw reset('read ECONNRESET');}),{code:'IMAGE_CONNECTION_RESET'});
  assert.equal(attempts,1);
});
