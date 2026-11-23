const test = require('node:test');
const assert = require('node:assert/strict');
const { recognize } = require('../server/wardrobe/recognize');
const actions = require('../miniprogram/packages/wardrobe/pages/manager/upload-actions');
const account = require('../miniprogram/shared/account-api');
const photo = require('../miniprogram/packages/wardrobe/utils/closet-photo');
const wardrobeActions = require('../miniprogram/packages/wardrobe/pages/manager/wardrobe-actions');
const store = require('../miniprogram/packages/wardrobe/utils/closet-store');

const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a4L0AAAAASUVORK5CYII=';
const categories = [{ name: '内搭', children: ['T恤'] }, { name: '下装', children: ['休闲裤'] }];
const top = { label: '蓝色上衣', category: '内搭', subcategory: 'T恤', color: '蓝色', seasons: ['夏季'] };
const pants = { label: '米色长裤', category: '下装', subcategory: '休闲裤', color: '米色', seasons: ['春季', '秋季'] };

test('album uploads open the form, isolate drafts across swipes and save the batch once', async t => {
  const previous = global.wx;
  t.after(() => { global.wx = previous; });
  let picker;
  global.wx = {
    chooseMedia(options) { picker = options; },
    saveWardrobePhoto: async path => path,
    pageScrollTo() {},
    showModal(options) { options.success({confirm:true}); }
  };
  const pending = new Map();
  t.mock.method(photo,'dataUrl',async path => path);
  t.mock.method(account,'call',(_url,_method,body) => new Promise(resolve => pending.set(body.image,resolve)));
  const save = t.mock.method(store,'addItems',() => {});
  const page = {
    ...wardrobeActions, ...actions,
    data:{categories,colors:[],uploadDrafts:[],uploadType:'item',screen:'tutorial'},
    go(screen,title) { this.setData({screen,title}); },
    setData(values) {
      for (const [key,value] of Object.entries(values)) {
        const index = /^uploadDrafts\[(\d+)\]$/.exec(key);
        if (index) this.data.uploadDrafts[Number(index[1])] = value;
        else this.data[key] = value;
      }
    },
    closeSheet() {}, refresh() {}, toast(message) { this.message = message; }
  };
  const pick = (...names) => picker.success({tempFiles:names.map(tempFilePath => ({tempFilePath}))});
  const swipe = current => {
    const dx = 90 * Math.sign(page.data.uploadIndex-current);
    page.imageDragStart({touches:[{clientX:120,clientY:100}],timeStamp:0});
    page.imageDragMove({touches:[{clientX:120+dx,clientY:100}],timeStamp:100});
    return page.imageDragEnd({changedTouches:[{clientX:120+dx,clientY:100}]});
  };
  const tick = () => new Promise(resolve => setImmediate(resolve));
  page.choosePhoto({currentTarget:{dataset:{source:'album'}}});
  assert.equal(picker.count,9);
  await pick('shirt','jeans','extra');
  assert.equal(page.data.screen,'upload');
  assert.equal(page.data.busy,false);
  assert.equal(pending.size,0);
  page.analyzeUploadPhoto();
  await tick();
  swipe(1);
  assert.ok(!pending.has('jeans'));
  page.analyzeUploadPhoto();
  await tick();
  pending.get('shirt')({items:[top]});
  await tick();
  assert.equal(page.data.draft.category,'');
  pending.get('jeans')({items:[pants]});
  await tick();
  assert.equal(page.data.draft.category,pants.category);
  page.setData({draft:{...page.data.draft,notes:'裤长合适'}});
  page.refreshUpload();
  swipe(0);
  page.analyzeUploadPhoto();
  await tick();
  pending.get('shirt')({items:[top]});
  await tick();
  assert.equal(page.data.draft.color,top.color);
  page.saveItem();
  assert.equal(save.mock.callCount(),0);
  assert.equal(page.data.uploadIndex,2);
  page.discardUpload();
  assert.equal(page.data.draft.notes,'裤长合适');
  page.replaceUploadPhoto();
  assert.equal(picker.count,1);
  await pick('replacement');
  assert.ok(!pending.has('replacement'));
  page.analyzeUploadPhoto();
  await tick();
  pending.get('replacement')({items:[pants]});
  await tick();
  const transform = t.mock.method(photo,'transform',async () => 'edited-jeans');
  const rotate = {currentTarget:{dataset:{action:'right'}}};
  page.transformPhoto(rotate);
  assert.equal(page.data.screen,'upload');
  await swipe(0);
  assert.equal(page.data.uploadIndex,0);
  assert.equal(page.data.uploadDrafts[1].image,'edited-jeans');
  await swipe(1);
  page.transformPhoto(rotate);
  await page.saveItem();
  assert.equal(transform.mock.calls[0].arguments[1].rotation,90);
  await page.saveItem();
  assert.equal(save.mock.callCount(),1);
  const [items] = save.mock.calls[0].arguments;
  assert.deepEqual(items.map(i=>[i.image,i.color,i.notes]),[['shirt',top.color,''],['edited-jeans',pants.color,'裤长合适']]);
});

test('picker previews temporary files and retries a partial batch save with only its final photos', async t => {
  const previous = global.wx;
  t.after(() => {global.wx = previous;});
  let picker, full = true;
  const copies = [];
  global.wx = {
    env:{USER_DATA_PATH:'wxfile://usr'}, chooseMedia:opts => {picker = opts;}, pageScrollTo() {},
    getFileSystemManager:() => ({copyFile({srcPath,destPath,success,fail}) {
      copies.push(srcPath);
      if (srcPath === 'cut.png' && full) return fail({errMsg:'copyFile:fail storage limit exceeded'});
      success({destPath});
    }})
  };
  const page = {...wardrobeActions, ...actions, data:{uploadType:'item', colors:[]},
    setData(values) {Object.assign(this.data,values);}, go(screen) {this.data.screen = screen;},
    refresh() {}, closeSheet() {}, toast(message) {this.message = message;}
  };
  const save = t.mock.method(store,'addItems',() => {});
  page.choosePhoto({currentTarget:{dataset:{source:'album'}}});
  await picker.success({tempFiles:[{tempFilePath:'first.jpg'},{tempFilePath:'second.jpg'}]});
  assert.equal(page.data.screen,'upload');
  assert.deepEqual(page.data.uploadDrafts.map(d=>d.image),['first.jpg','second.jpg']);
  assert.deepEqual(copies,[]);
  page.data.uploadDrafts.forEach(draft => Object.assign(draft,{category:'内搭',color:'蓝色',season:'夏季'}));
  Object.assign(page.data.uploadDrafts[1],{image:page.stageUploadPhoto('cut.png'),originalImage:'second.jpg'});
  await page.saveItem();
  assert.match(page.message,/空间不足/);
  assert.equal(save.mock.callCount(),0);
  assert.equal(page.data.screen,'upload');
  full = false;
  await page.saveItem();
  assert.deepEqual(copies,['first.jpg','cut.png','cut.png']);
  const [first,second] = save.mock.calls[0].arguments[0];
  assert.match(first.image,/^wxfile:\/\/usr\/closet-/);
  assert.equal(second.originalImage,undefined);
  assert.match(second.image,/^wxfile:\/\/usr\/closet-/);
});

test('full storage reuses an identical legacy wardrobe file and rejects same-sized different photos', async t => {
  const previous = global.wx;
  t.after(() => {global.wx = previous;});
  const hash = 'a'.repeat(40);
  const dir = 'wxfile://usr';
  const files = new Map([['tmp.jpg',hash],[dir+'/closet-old1.jpg','b'.repeat(40)],[dir+'/closet-old2.jpg',hash]]);
  global.wx = {
    env:{USER_DATA_PATH:dir},
    getFileInfo:({filePath,success,fail}) => files.has(filePath) ? success({size:10,digest:files.get(filePath)}) : fail({}),
    getFileSystemManager:() => ({
      copyFile:({fail}) => fail({errMsg:'copyFile:fail storage limit exceeded'}),
      readdir:({success}) => success({files:['closet-old1.jpg','closet-old2.jpg']}),
      getFileInfo:({success}) => success({size:10})
    })
  };
  assert.equal(await photo.save('tmp.jpg'),dir+'/closet-old2.jpg');
  files.set('tmp.jpg','c'.repeat(40));
  await assert.rejects(photo.save('tmp.jpg'),/空间不足/);
});

test('quota recovery removes abandoned files and protects other accounts, live drafts and recent writes', async t => {
  const previous = {wx:global.wx,pages:global.getCurrentPages};
  t.after(() => {global.wx = previous.wx; global.getCurrentPages = previous.pages;});
  const files = new Set(['closet-used.jpg','cutout-draft.png','closet-unused.jpg','cutout-adopted.png','cutout-new.png','notes.txt']);
  const stored = {image:'http://usr/closet-used.jpg',recent:'wxfile://usr/cutout-adopted.png'};
  const page = {...wardrobeActions,...actions,data:{screen:'upload',uploadDrafts:[],
    draft:{image:'tmp.jpg',category:'内搭',color:'蓝色',season:'夏季'}},uploadPhotoFiles:new Map([['tmp.jpg',null],['tmp2.jpg','wxfile://usr/cutout-draft.png']]),
    setData(values) {Object.assign(this.data,values);}, refresh() {}, toast(message) {this.message = message;}};
  let attempts = 0;
  const old = Math.floor(Date.now()/1000) - 7200;
  global.getCurrentPages = () => [page];
  global.wx = {
    env:{USER_DATA_PATH:'wxfile://usr'},pageScrollTo() {},
    getStorageInfoSync:()=>({keys:['another-account']}),getStorageSync:()=>stored,
    getFileSystemManager:()=>({
      readdirSync:()=>[...files],
      statSync:path=>({isFile:()=>true,size:123,lastModifiedTime:path.endsWith('new.png')?Date.now():old}),
      unlinkSync(path) {files.delete(path.split('/').pop());},
      copyFile({success,fail}) {attempts++; if (files.has('closet-unused.jpg')) fail({errMsg:'storage limit exceeded'}); else success({});}
    })
  };
  const save = t.mock.method(store,'addItems',() => {});
  await page.saveItem();
  assert.equal(attempts,2);
  assert.deepEqual([...files],['closet-used.jpg','cutout-draft.png','cutout-adopted.png','cutout-new.png','notes.txt']);
  assert.equal(save.mock.callCount(),1);
});

test('saving retries a stale simulator quota even with no abandoned pictures', async t => {
  const previous = global.wx;
  t.after(() => { global.wx = previous; });
  let stale = true, writes = 0, emptyDir;
  global.wx = {
    env:{USER_DATA_PATH:'http://usr'}, getDeviceInfo:() => ({platform:'devtools'}), pageScrollTo() {},
    getFileSystemManager:() => ({
      copyFile(options) {
        writes++;
        if (stale) options.fail({errMsg:'copyFile:fail the maximum size of the file storage limit is exceeded'});
        else options.success({});
      },
      mkdir(options) {
        emptyDir = options.dirPath;
        assert.match(emptyDir,/^http:\/\/usr\/wardrobe-quota-[a-z0-9]+$/);
        options.success({});
      },
      rmdir(options) {
        assert.equal(options.dirPath,emptyDir);
        assert.equal(options.recursive,false);
        stale = false;
        options.success({});
      }
    })
  };
  const page = {...actions,...wardrobeActions, data:{screen:'upload',uploadDrafts:[],
    draft:{image:'http://tmp/shirt.png',category:'内搭',color:'蓝色',season:'夏季'}},
    setData(values){Object.assign(this.data,values);},refresh(){},toast(message){this.message=message;}};
  page.stageUploadPhoto(page.data.draft.image);
  const save = t.mock.method(store,'addItems',() => {});
  await page.saveItem();
  assert.equal(writes,2);
  assert.equal(save.mock.callCount(),1);
  assert.equal(page.message,'服饰已保存');
});

test('recognition sends the photo and current catalog and returns only supported attribute values', async () => {
  const settings = { baseUrl: 'https://model.test', apiKey: 'test', model: 'vision', timeout: 5000 };
  const fetchModel = async (url, options) => {
    const content = JSON.parse(options.body).messages[1].content;
    assert.equal(content[1].image_url.url, image);
    assert.deepEqual(JSON.parse(content[0].text).categories, categories);
    const items = [top, { ...pants, subcategory: 'T恤', color: '未知', seasons: ['秋季', '秋季', '假期'] }];
    return { ok: true, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ items }) } }] }) };
  };
  const result = await recognize({ image, categories }, settings, fetchModel);
  assert.deepEqual(result.items, [top, { ...pants, subcategory: '', color: '', seasons: ['秋季'] }]);
  await assert.rejects(recognize({ image: 'file.jpg', categories }, settings), { code: 'INVALID_IMAGE' });
});

function editor(t, items) {
  t.mock.method(photo, 'transform', async () => image);
  t.mock.method(account, 'call', async () => ({ items }));
  const page = {
    ...actions,
    data: { categories, colors: [], screen: 'upload',
      draft: { image, originalImage:'', rating: 4, notes: '已有备注', category: '', color: '', seasons: [] } },
    setData(changes) { Object.assign(this.data, changes); },
    toast(message) { this.message = message; }
  };
  page.transformPhoto({currentTarget:{dataset:{action:'larger'}}});
  return page;
}

test('one garment prefills the editable draft without changing unrelated fields', async t => {
  const page = editor(t, [top]);
  await page.confirmPhoto();
  assert.equal(account.call.mock.callCount(),0);
  await page.analyzeUploadPhoto();
  assert.deepEqual(page.data.draft, { image, originalImage:'', rating: 4, notes: '已有备注', category: '内搭',
    subcategory: 'T恤', color: '蓝色', seasons: ['夏季'], season: '夏季' });
  assert.equal(page.data.screen, 'upload');
  assert.equal(page.data.busy, false);
});

test('several garments use only the attributes of the chosen item', async t => {
  const outlines = [[[100,510],[800,505],[650,980],[300,980]]];
  const page = editor(t, [top, {...pants,outlines}]);
  const cut = t.mock.method(require('../miniprogram/packages/wardrobe/utils/closet-cutout'),'removeBackground',async () => 'cropped.png');
  const previous = global.wx;
  t.after(() => { global.wx = previous; });
  global.wx = { showActionSheet(options) {
    assert.deepEqual(options.itemList, [top.label, pants.label]);
    options.success({ tapIndex: 1 });
  } };
  await page.confirmPhoto();
  await page.analyzeUploadPhoto();
  assert.deepEqual(cut.mock.calls[0].arguments,[image,false,outlines,page]);
  assert.equal(page.data.draft.image,'cropped.png');
  assert.equal(page.data.draft.originalImage,image);
  page.restoreUploadPhoto();
  assert.equal(page.data.draft.image,image);
  assert.equal(page.data.draft.subcategory, '休闲裤');
  assert.equal(page.data.draft.color, '米色');
  assert.deepEqual(page.data.draft.seasons, pants.seasons);
});

test('the picker lists matching left and right shoes once and cuts both outlines', async t => {
  const shoe = {category:'鞋子', subcategory:'休闲鞋', color:'白色', seasons:['春季']};
  const left = {...shoe, label:'左脚白色休闲鞋', outlines:[[[100,800],[200,800],[200,900]]]};
  const right = {...shoe, label:'右脚白色休闲鞋', outlines:[[[600,800],[700,800],[700,900]]]};
  const boot = {...shoe, label:'右脚黑色短靴', subcategory:'靴子', color:'黑色'};
  const page = editor(t, [top, left, boot, right]);
  const cut = t.mock.method(require('../miniprogram/packages/wardrobe/utils/closet-cutout'),'removeBackground',async () => 'shoes.png');
  const previous = global.wx;
  t.after(() => { global.wx = previous; });
  global.wx = { showActionSheet(options) {
    assert.deepEqual(options.itemList, [top.label, '白色休闲鞋', boot.label]);
    options.success({tapIndex:1});
  } };
  await page.confirmPhoto();
  await page.analyzeUploadPhoto();
  assert.deepEqual(cut.mock.calls[0].arguments, [image,false,[...left.outlines,...right.outlines],page]);
  assert.equal(page.data.draft.image,'shoes.png');
});

test('a small cutout can preview inline when the canvas is unavailable and retry storage on completion', async t => {
  const outlines = [[[100,100],[500,100],[500,400]]];
  const page = editor(t, [{...top,outlines},pants]);
  page.cancelPhotoEditor();
  Object.assign(page, {saveItem:wardrobeActions.saveItem, refresh() {}});
  Object.assign(page.data, {draft:{...page.data.draft,image:'original.jpg'},uploadDrafts:[],uploadIndex:0});
  const previous = global.wx;
  t.after(() => {global.wx = previous;});
  let writable = false;
  global.wx = {
    env:{USER_DATA_PATH:'wxfile://usr'},
    base64ToArrayBuffer: data => Uint8Array.from(Buffer.from(data,'base64')).buffer,
    getFileSystemManager:() => ({writeFile({data,success,fail}) {
      assert.equal(Buffer.from(data).readUInt32BE(), 0x89504e47);
      if (writable) success(); else fail({errMsg:'writeFile:fail storage limit exceeded'});
    }}),
    showActionSheet:({success}) => success({tapIndex:0}), pageScrollTo() {}
  };
  t.mock.method(photo,'dataUrl',async () => image);
  const save = t.mock.method(store,'addItems',() => {});
  account.call.mock.mockImplementation(async route => route.endsWith('/recognize') ? {items:[{...top,outlines},pants]} : {image});
  await page.analyzeUploadPhoto();
  assert.equal(page.data.draft.image,image);
  assert.equal(page.data.draft.originalImage,'original.jpg');
  await page.saveItem();
  assert.match(page.message,/空间/);
  assert.equal(save.mock.callCount(),0);
  writable = true;
  await page.saveItem();
  assert.match(save.mock.calls[0].arguments[0][0].image,/^wxfile:\/\/usr\/cutout-.*\.png$/);
  assert.equal(account.call.mock.callCount(),2);
});

test('a large automatic cutout uses a temporary PNG even when persistent storage is full', async t => {
  const previous = global.wx;
  t.after(() => {global.wx = previous;});
  const page = editor(t, []);
  page.cancelPhotoEditor();
  Object.assign(page, {saveItem:wardrobeActions.saveItem, refresh() {}});
  Object.assign(page.data, {uploadDrafts:[], uploadIndex:0});
  Object.assign(page.data.draft,{image:'original.jpg',category:'内搭',color:'蓝色',season:'夏季'});
  const large = 'data:image/png;base64,' + 'A'.repeat(1024 * 1024);
  const temp = 'wxfile://tmp/preview.png';
  const bitmap = {width:1024,height:1536,set src(data) {assert.equal(data,large); this.onload();}};
  const canvas = {createImage:()=>bitmap, getContext:()=>({drawImage(drawn) {assert.equal(drawn,bitmap);}})};
  let full = true, copies = 0;
  global.wx = {
    env:{USER_DATA_PATH:'wxfile://usr'},
    createSelectorQuery:()=>({in(owner) {assert.equal(owner,page);return this;},
      select(id) {assert.equal(id,'#cutout-preview');return this;},node() {return this;},exec(done) {done([{node:canvas}]);}}),
    canvasToTempFilePath(options) {
      assert.equal(options.canvas,canvas);
      assert.deepEqual([canvas.width,canvas.height,options.destWidth,options.destHeight,options.fileType],[1024,1536,1024,1536,'png']);
      options.success({tempFilePath:temp});
    },
    getFileSystemManager:()=>({copyFile(options) {
      copies++;
      assert.equal(options.srcPath,temp);
      if (full) options.fail({errMsg:'copyFile:fail file storage limit exceeded'}); else options.success({});
    }}),
    pageScrollTo() {}
  };
  t.mock.method(photo,'dataUrl',async () => image);
  account.call.mock.mockImplementation(async () => ({image:large}));
  const save = t.mock.method(store,'addItems',() => {});
  await page.photoAI();
  assert.equal(page.data.draft.image,temp);
  assert.equal(page.data.draft.originalImage,'original.jpg');
  assert.equal(copies,0);
  await page.saveItem();
  assert.match(page.message,/小程序图片存储空间不足/);
  assert.equal(save.mock.callCount(),0);
  assert.equal(page.data.draft.image,temp);
  full = false;
  await page.saveItem();
  assert.match(save.mock.calls[0].arguments[0][0].image,/^wxfile:\/\/usr\/closet-/);
  assert.equal(account.call.mock.callCount(),1);
  assert.equal(photo.isStorageFull('writeFile:fail maximum payload length exceeded'),false);
});

test('automatic cutout retries the chosen garment after a service failure', async t => {
  const outlines = [[[200,200],[600,200],[550,490]]];
  const page = editor(t,[{...top,outlines},pants]);
  page.cancelPhotoEditor();
  const previous = global.wx;
  t.after(() => {global.wx = previous;});
  global.wx = {showActionSheet:({success}) => success({tapIndex:0})};
  const cut = t.mock.method(require('../miniprogram/packages/wardrobe/utils/closet-cutout'), 'removeBackground',
    async () => {throw Error('抠图服务暂不可用');});
  await page.analyzeUploadPhoto();
  assert.equal(page.data.draft.image,image);
  cut.mock.mockImplementation(async () => 'shirt.png');
  await page.photoAI();
  assert.deepEqual(cut.mock.calls[1].arguments,[image,false,outlines,page]);
  assert.equal(page.data.draft.image,'shirt.png');
  assert.equal(account.call.mock.callCount(),1);
});

test('empty and unavailable recognition both preserve the photo for manual entry', async t => {
  const page = editor(t, []);
  for (const fail of [false, true]) {
    if (!page.data.editingPhoto) page.openPhotoEditor();
    if (fail) account.call.mock.mockImplementation(async () => { throw Error('offline'); });
    await page.confirmPhoto();
    await page.analyzeUploadPhoto();
    assert.equal(page.data.screen, 'upload');
    assert.equal(page.data.draft.image, image);
    assert.equal(page.data.draft.category, '');
    assert.match(page.message, /手动填写/);
  }
});

test('editing an existing photo preserves manually chosen fields and skips recognition', async t => {
  const page = editor(t, [top]);
  page.data.draft.category = '自定义分类';
  await page.confirmPhoto();
  assert.equal(account.call.mock.callCount(), 0);
  assert.equal(page.data.draft.category, '自定义分类');
});

test('the initial preview supports direct cutout, restore and dragging without opening an editor', async t => {
  const page = editor(t, []);
  page.cancelPhotoEditor();
  const cut = t.mock.method(require('../miniprogram/packages/wardrobe/utils/closet-cutout'),'removeBackground',async () => 'cut.png');
  const previous = global.wx;
  t.after(() => { global.wx = previous; });
  global.wx = {getWindowInfo:() => ({windowWidth:375})};
  await page.photoAI();
  assert.equal(page.data.draft.image,'cut.png');
  assert.deepEqual(cut.mock.calls[0].arguments,[image,false,undefined,page]);
  page.restoreUploadPhoto();
  assert.equal(page.data.draft.image,image);
  page.imageDragStart({timeStamp:0,touches:[{clientX:50,clientY:70}]});
  page.imageDragMove({timeStamp:20,touches:[{clientX:80,clientY:70}]});
  assert.equal(page.data.imageX,10);
  await page.confirmPhoto();
  assert.equal(photo.transform.mock.calls[0].arguments[1].x,10);
  assert.equal(account.call.mock.callCount(),0);
});

test('a missing endpoint can be retried from the draft without replacing a manual color', async t => {
  const page = editor(t, []);
  account.call.mock.mockImplementation(async () => { throw Object.assign(Error('missing route'), { status: 404 }); });
  await page.confirmPhoto();
  await page.analyzeUploadPhoto();
  assert.match(page.message, /后端缺少/);
  page.data.draft.color = '灰色';
  account.call.mock.mockImplementation(async () => ({ items: [top] }));
  await page.analyzeUploadPhoto();
  assert.equal(photo.transform.mock.callCount(), 1);
  assert.equal(page.data.draft.color, '灰色');
  assert.equal(page.data.draft.subcategory, 'T恤');
  assert.deepEqual(page.data.draft.seasons, ['夏季']);
  assert.equal(page.data.busy, false);
});
