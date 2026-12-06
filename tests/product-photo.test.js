const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {generateProductPhoto,productPhotoJobs} = require('../server/wardrobe/product-photo');
const bytes = fs.readFileSync(path.join(__dirname,'../config/mock/photos/male-full-body.jpg'));
const source = 'data:image/jpeg;base64,' + bytes.toString('base64');

test('the product edit uses only the localized garment when a crop is available', async () => {
  const target = {description:['蓝色短袖','上装'],garmentBox:[200,180,820,540]};
  const output = await generateProductPhoto(source,target,{},async (refs,prompt,size)=>{
    assert.equal(refs.length,1);
    assert.match(refs[0],/^data:image\/jpeg;base64,/);
    assert.notEqual(refs[0],source);
    assert.match(prompt,/蓝色短袖/);
    assert.equal(size,'1024x1024');
    return 'generated';
  },async()=>true);
  assert.equal(output,'generated');
});

test('a mixed skirt and boots image is retried and cannot be saved after two failed inspections', async () => {
  const target={description:['深灰百褶半身裙','下装']};
  let count=0;
  const edit=async()=>++count;
  assert.equal(await generateProductPhoto(source,target,{},edit,async n=>n===2),2);
  await assert.rejects(generateProductPhoto(source,target,{},edit,async()=>false),/单品检查/);
  assert.equal(count,4);
});

test('a repeated product render request shares one owner-scoped job', async () => {
  let calls=0;
  const jobs=productPhotoJobs({apiKey:'test'},async()=>{calls++;return source;});
  const input={requestId:'product-01',image:source,item:{label:'衬衫'}};
  const {id}=jobs.create('first',input);
  assert.equal(jobs.create('first',input).id,id);
  const ids=new Set([id]);
  for(let i=2;i<=6;i++) ids.add(jobs.create('first',{...input,requestId:'product-0'+i}).id);
  assert.equal(ids.size,6);
  assert.throws(()=>jobs.create('first',{...input,requestId:'product-07'}),{status:429});
  assert.throws(()=>jobs.read('second',id),/过期/);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls,6);
  assert.equal(jobs.read('first',id).image,source);
});
