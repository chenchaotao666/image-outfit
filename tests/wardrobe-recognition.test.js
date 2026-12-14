const test = require('node:test');
const assert = require('node:assert/strict');
const { recognize } = require('../server/wardrobe/recognize');
const { recognizeReference } = require('../server/wardrobe/recognize');
const actions = require('../miniprogram/packages/wardrobe/pages/manager/upload-actions');
const account = require('../miniprogram/shared/account-api');
const photo = require('../miniprogram/packages/wardrobe/utils/closet-photo');
const wardrobeActions = require('../miniprogram/packages/wardrobe/pages/manager/wardrobe-actions');
const store = require('../miniprogram/packages/wardrobe/utils/closet-store');

const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a4L0AAAAASUVORK5CYII=';
const categories = [{ name: '内搭', children: ['T恤'] }, { name: '下装', children: ['休闲裤'] }];
const top = { label: '蓝色上衣', category: '内搭', subcategory: 'T恤', color: '蓝色', seasons: ['夏季'] };
const pants = { label: '米色长裤', category: '下装', subcategory: '休闲裤', color: '米色', seasons: ['春季', '秋季'] };

test('穿搭照片使用衣橱候选项及详情页温度、多选和标签格式', async () => {
  const {groups, choices} = require('../miniprogram/packages/wardrobe/utils/garment-catalog');
  const {items} = await recognizeReference(image, {apiKey:'test', timeout:5000}, async (_, request) => {
    const {messages} = JSON.parse(request.body);
    assert.match(messages[0].content, /temperature/);
    const options = JSON.parse(messages[1].content[0].text);
    for (const {name, children} of options.categories) assert.deepEqual(children, groups[name]);
    for (const key of ['fabric','pattern','fit','length','sleeve','thickness','style','occasion'])
      assert.deepEqual(options[key], choices[key]);
    assert.deepEqual(options.colors, choices.color);
    assert.deepEqual(options.seasons, choices.season);
    const result = [{name:'藏青夹克',category:'外套',subcategory:'夹克',color:'藏青',
      fabric:['牛仔','其它'],style:['休闲','街头','未定义'],occasion:['日常','旅行'],
      temperature:[12,22],tags:['翻领','拉链门襟']}, {...pants,sleeve:'长袖',temperature:[30,10]}];
    return {ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify({items:result})}}]})};
  });
  assert.equal(items[0].temperature,'12°C ~ 22°C');
  assert.equal(items[0].fabric,'牛仔 · 其它');
  assert.equal(items[0].style,'休闲 · 街头');
  assert.equal(items[0].occasion,'日常 · 旅行');
  assert.deepEqual(items[0].tags,['翻领','拉链门襟']);
  assert.equal(items[1].sleeve,undefined);
  assert.equal(items[1].temperature,undefined);
});

test('album uploads open the form, isolate drafts across swipes and save the batch once', async t => {
  const previous = global.wx;
  t.after(() => { global.wx = previous; });
  let picker;
  global.wx = {
    chooseMedia(options) { picker = options; },

    pageScrollTo() {},
    showModal(options) { options.success({confirm:true}); }
  };
  t.mock.method(photo,'save',async path => path);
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
  };
  t.mock.method(photo,'save',async path => {
    copies.push(path);
    if (path === 'cut.png' && full) throw Error('上传失败');
    return 'https://images.test/'+path;
  });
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
  assert.match(page.message,/上传失败/);
  assert.equal(save.mock.callCount(),0);
  assert.equal(page.data.screen,'upload');
  full = false;
  await page.saveItem();
  assert.deepEqual(copies,['first.jpg','cut.png','cut.png']);
  const [first,second] = save.mock.calls[0].arguments[0];
  assert.equal(first.image,'https://images.test/first.jpg');
  assert.equal(second.originalImage,undefined);
  assert.equal(second.image,'https://images.test/cut.png');
});

test('saving a wardrobe photo reads the temporary file and retains only the server URL', async t => {
  const previous = global.wx;
  t.after(() => {global.wx = previous;});
  global.wx = {getFileSystemManager:() => ({readFile(opts) {
    assert.equal(opts.filePath,'tmp.png');
    opts.success({data:image.split(',')[1]});
  }})};
  const id = 'a'.repeat(64);
  const upload = t.mock.method(account,'call',async (route,method,body) => {
    assert.equal(route,'/wardrobe/photos');
    assert.equal(method,'POST');
    assert.equal(body.image,image);
    return {id};
  });
  const url = await photo.save('tmp.png');
  assert.equal(url,account.BASE+'/wardrobe/photos/'+id);
  assert.equal(await photo.save(url),url);
  assert.equal(upload.mock.callCount(),1);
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

test('manual entry saves each photo with all five basic fields empty', async t => {
  const previous = global.wx;
  t.after(() => { global.wx = previous; });
  global.wx = {pageScrollTo() {}};
  t.mock.method(photo,'save',async () => 'https://images.test/item');
  const save = t.mock.method(store, 'addItems', () => {});
  const drafts = [{image, name:''}, {image, name:'我的衣物'}];
  const page = {
    ...wardrobeActions, ...actions,
    data:{screen:'upload', manualEntry:true, uploadIndex:0, uploadDrafts:drafts, draft:drafts[0], colors:[]},
    setData(changes) { Object.assign(this.data, changes); },
    refresh() {}, toast() {}
  };
  await page.confirmRecognitionDraft();
  assert.equal(page.data.uploadIndex, 1);
  await page.confirmRecognitionDraft();
  assert.deepEqual(save.mock.calls.map(call => call.arguments[0]), [
    [{image:'https://images.test/item', name:'未命名衣物'}], [{image:'https://images.test/item', name:'我的衣物'}]
  ]);
});

test('recognition review saves individually and skips an incomplete draft', async t => {
  const previous = global.wx;
  t.after(() => { global.wx = previous; });
  global.wx = {pageScrollTo() {}};
  t.mock.method(photo,'save',async () => 'https://images.test/item');
  const save = t.mock.method(store, 'addItems', () => {});
  const draft = {image, category:'上装', season:'夏季', color:'蓝色'};
  const drafts = [{...draft, name:'第一件'}, {image}, {...draft, name:'第三件'}];
  const page = {
    ...wardrobeActions, ...actions,
    data:{screen:'upload', recognitionPreview:true, uploadIndex:0, uploadDrafts:drafts, draft:drafts[0], colors:[]},
    setData(changes) { Object.assign(this.data, changes); },
    refresh() {}, toast() {}
  };
  await page.confirmRecognitionDraft();
  assert.equal(page.data.uploadIndex, 1);
  assert.deepEqual(save.mock.calls[0].arguments[0].map(item => item.name), ['第一件']);
  await page.nextRecognitionDraft();
  assert.equal(page.data.uploadIndex, 2);
  assert.equal(save.mock.callCount(), 1);
  await page.confirmRecognitionDraft();
  assert.deepEqual(save.mock.calls[1].arguments[0].map(item => item.name), ['第三件']);
  assert.equal(page.data.tab, 'closet');
});

test('one garment prefills the editable draft without changing unrelated fields', async t => {
  const page = editor(t, [top]);
  await page.confirmPhoto();
  assert.equal(account.call.mock.callCount(),0);
  await page.analyzeUploadPhoto();
  assert.deepEqual(page.data.draft, { image, recognized:true, originalImage:'', rating: 4, notes: '已有备注', category: '内搭',
    name: top.label, subcategory: 'T恤', color: '蓝色', seasons: ['夏季'], season: '夏季' });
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
    showActionSheet:({success}) => success({tapIndex:0}), pageScrollTo() {}
  };
  t.mock.method(photo,'dataUrl',async () => image);
  const save = t.mock.method(store,'addItems',() => {});
  account.call.mock.mockImplementation(async (route,method,body) => {
    if (route.endsWith('/photos')) {
      assert.equal(body.image,image);
      if (!writable) throw Error('上传失败');
      return {id:'b'.repeat(64)};
    }
    return route.endsWith('/recognize') ? {items:[{...top,outlines},pants]} : {image};
  });
  await page.analyzeUploadPhoto();
  assert.equal(page.data.draft.image,image);
  assert.equal(page.data.draft.originalImage,'original.jpg');
  await page.saveItem();
  assert.match(page.message,/上传失败/);
  assert.equal(save.mock.callCount(),0);
  writable = true;
  await page.saveItem();
  assert.equal(save.mock.calls[0].arguments[0][0].image,account.BASE+'/wardrobe/photos/'+'b'.repeat(64));
  assert.equal(account.call.mock.callCount(),4);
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
    pageScrollTo() {}
  };
  t.mock.method(photo,'save',async path => {
    copies++;
    assert.equal(path,temp);
    if (full) throw Error('上传失败');
    return 'https://images.test/preview';
  });
  t.mock.method(photo,'dataUrl',async () => image);
  account.call.mock.mockImplementation(async () => ({image:large}));
  const save = t.mock.method(store,'addItems',() => {});
  await page.photoAI();
  assert.equal(page.data.draft.image,temp);
  assert.equal(page.data.draft.originalImage,'original.jpg');
  assert.equal(copies,0);
  await page.saveItem();
  assert.match(page.message,/上传失败/);
  assert.equal(save.mock.callCount(),0);
  assert.equal(page.data.draft.image,temp);
  full = false;
  await page.saveItem();
  assert.equal(save.mock.calls[0].arguments[0][0].image,'https://images.test/preview');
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

test('studio recognition validates visual attributes and accepts label evidence for composition, brand and size', async () => {
  const {recognitionCategories,choices} = require('../miniprogram/packages/wardrobe/utils/garment-catalog');
  const studio = recognitionCategories([{name:'定制',children:['衬衫']}]);
  assert.ok(studio.find(c=>c.name==='外套').children.includes('皮衣'));
  assert.deepEqual(studio.find(c=>c.name==='定制').children,['衬衫']);
  const item = {label:'针织开衫',category:'外套',subcategory:'开衫',color:'米色',seasons:['秋季'],
    fabric:['平纹针织面料','羊毛','针织面料'],pattern:'纯色',fit:'合身',length:'常规',sleeve:'长袖',thickness:'适中',
    style:['简约','虚构','休闲'],occasion:'通勤、日常',temperature:[12,22],brand:'Example',size:'M',price:'298'};
  const withTag = {...item,labelText:'Example M 100% Wool',temperature:[30,12]};
  const fetchModel = async (_,opts) => {
    const input = JSON.parse(JSON.parse(opts.body).messages[1].content[0].text);
    for (const key of ['fabric','pattern','fit','length','sleeve','thickness','style','occasion']) {
      assert.deepEqual(input[key],choices[key]);
    }
    assert.deepEqual(input.categories,studio);
    assert.deepEqual(input.colors,choices.color);
    assert.deepEqual(input.seasons,choices.season);
    assert.deepEqual(input.sizes,require('../miniprogram/packages/wardrobe/utils/garment-catalog').commonSizes);
    return {ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify({items:[item,withTag]})}}]})};
  };
  const {items:[plain,tagged]} = await recognize({image,catalogVersion:2,categories:studio},
    {apiKey:'test',baseUrl:'https://model.test',model:'vision',timeout:1000},fetchModel);
  assert.deepEqual(plain,{label:'针织开衫',category:'外套',subcategory:'开衫',color:'米白',seasons:['秋季'],fabric:'毛线/针织 · 其它',
    pattern:'纯色',fit:'合身',length:'常规',sleeve:'长袖',thickness:'适中',style:'简约 · 休闲',occasion:'通勤 · 日常',temperature:'12°C ~ 22°C'});
  assert.equal(tagged.fabric,'毛线/针织 · 其它');assert.equal(tagged.brand,'Example');assert.equal(tagged.size,'M');assert.equal(tagged.temperature,undefined);
});

test('a new studio photo fills the editable draft and review rows without replacing manual choices', async t => {
  const page=editor(t,[{...top,fabric:'针织',pattern:'纯色',fit:'合身',length:'常规',sleeve:'长袖',style:'简约 · 休闲',occasion:'通勤',temperature:'12°C ~ 22°C'}]);
  page.studioUpload=true;page.data.draft.fit='宽松';await page.confirmPhoto();await page.analyzeUploadPhoto();
  assert.equal(account.call.mock.calls[0].arguments[2].catalogVersion,2);
  assert.equal(page.data.draft.fit,'宽松');assert.equal(page.data.draft.sleeve,'长袖');assert.equal(page.data.draft.fabric,'毛线/针织');
  assert.equal(page.data.uploadDetailSections.flatMap(s=>s.rows).find(f=>f.key==='style').value,'简约 · 休闲');
  page.data.draft.occasion='旅行';page.clearRecognizedValues(page.data.draft,image);
  assert.equal(page.data.draft.sleeve,'');assert.equal(page.data.draft.fit,'宽松');assert.equal(page.data.draft.occasion,'旅行');
});

test('detail completion matches the chosen garment in a group photo, preserving legacy seasonal and manual fields', async t => {
  const media=require('../miniprogram/packages/wardrobe/pages/manager/studio-media');
  const previous=global.wx;t.after(()=>{global.wx=previous;});
  global.wx={showActionSheet:({success})=>success({tapIndex:1})};
  const current={id:'t',image,category:'下装',color:'黑色',season:'冬季',name:'我的长裤'};
  const p={...media,data:{detail:current,screen:'item',categories,fillingAttributes:{}},setData(patch){Object.assign(this.data,patch);},toast(){},updateGarment:patch=>{Object.assign(current,patch);return true;}};
  t.mock.method(photo,'dataUrl',async()=>image);
  t.mock.method(account,'call',async()=>({items:[{...top,sleeve:'短袖'}, {...pants,fabric:'牛仔',length:'长款',fit:'宽松',style:'通勤'}]}));
  await p.completeAttributes();
  assert.equal(current.name,'我的长裤');assert.equal(current.subcategory,'休闲裤');assert.equal(current.color,'黑色');
  assert.equal(current.season,'冬季');assert.equal(current.seasons,undefined);assert.equal(current.sleeve,undefined);
  assert.equal(current.fabric,'牛仔');assert.deepEqual(p.data.fillingAttributes,{});assert.equal(current.fit,'宽松');assert.equal(current.style,'通勤');
});

test('detail completion offers a knit suggestion for an unrecognized T-shirt fabric only with confirmation', async t => {
  const media = require('../miniprogram/packages/wardrobe/pages/manager/studio-media');
  const previous = global.wx;
  t.after(() => { global.wx = previous; });
  const detail = {id:'tee', image, category:'上装', subcategory:'T恤'};
  const page = {...media, data:{detail,screen:'item',categories,fillingAttributes:{}},
    setData(patch){Object.assign(this.data,patch);}, toast(){},
    updateGarment(patch){Object.assign(detail,patch);return true;}};
  t.mock.method(photo,'dataUrl',async()=>image);
  t.mock.method(account,'call',async()=>({items:[{subcategory:'T恤'}]}));
  for (const confirm of [false,true]) {
    global.wx = {showModal(options){
      assert.equal(options.confirmText,'填为针织');
      options.success({confirm});
    }};
    await page.completeAttributes();
    assert.equal(detail.fabric,confirm ? '毛线/针织' : undefined);
    assert.deepEqual(page.data.fillingAttributes,{});
  }
});

test('default studio photo catalog matches the detail families and keeps visible custom entries', () => {
  const {groups,recognitionCategories} = require('../miniprogram/packages/wardrobe/utils/garment-catalog');
  const defaults = store.read(null).categories;
  const expected = Object.entries(groups).map(([name,children])=>({name,children}));
  assert.deepEqual(recognitionCategories(defaults),expected);
  const coat = {...defaults[0],children:[...defaults[0].children,'棒球夹克','旧选项'],hiddenChildren:['旧选项']};
  assert.deepEqual(recognitionCategories([coat]).find(c=>c.name==='外套').children,[...groups.外套,'棒球夹克']);
});

test('fine color, visible tags and stylist advice reach the same rows as wardrobe details without overriding owner data', async () => {
  const {recognitionPatch} = require('../miniprogram/packages/wardrobe/utils/recognition-items');
  const {describe} = require('../miniprogram/packages/wardrobe/pages/manager/studio-model');
  const modelItem = {...top,name:'紫红色针织开衫',label:undefined,seasons:undefined,season:['春','秋季'],color:'红色',shade:'紫红色',tags:['圆领','纽扣','圆领','待补充'],styleNote:'配米白色直筒裤，可呼应开衫柔和的色调。',
    purchaseDate:'2020-01-01',location:'书房',notes:'旧衣',wearCount:5};
  const fetchModel = async (_,options) => {
    const input=JSON.parse(JSON.parse(options.body).messages[1].content[0].text);
    assert.equal(input.detailFields.tags,'标签');assert.equal(input.detailFields.styleNote,'小奇建议');
    return {ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify({items:[modelItem]})}}]})};
  };
  const {items:[item]}=await recognize({image,categories,catalogVersion:2},{model:'test',apiKey:'test',baseUrl:'https://model.test',timeout:1000},fetchModel);
  const draft=recognitionPatch({},item);
  const rows=describe(draft).flatMap(s=>s.rows);
  assert.equal(draft.name,'紫红色针织开衫');assert.deepEqual(draft.seasons,['春季','秋季']);
  assert.equal(draft.color,'红色');assert.equal(rows.find(r=>r.key==='color').value,'紫红色');
  assert.equal(rows.find(r=>r.key==='tags').value,'圆领 · 纽扣');assert.equal(draft.styleNote,modelItem.styleNote);
  assert.ok(['purchaseDate','location','notes','wearCount'].every(k=>!(k in draft)));
  const manual={color:'灰色',tags:['我的标签'],styleNote:'已经写过'};
  const patch=recognitionPatch(manual,item);
  assert.ok(['color','colorShade','tags','styleNote'].every(k=>!(k in patch)));
});

test('material survives an empty fabric field, compound texture names and label-only composition', async () => {
  const variants = [
    {...top, fabric:[], material:'棉质针织面料'},
    {...top, labelText:'成分：95% Cotton / 5% Spandex'},
    {...top, fabric:'棉'},
  ];
  const fetchModel = async () => ({ok:true,json:async () => ({choices:[{
    finish_reason:'stop',message:{content:JSON.stringify({items:variants})},
  }]})});
  const result = await recognize({image,categories}, {apiKey:'test',baseUrl:'https://model.test',timeout:1000}, fetchModel);
  assert.deepEqual(result.items.map(item => item.fabric), ['毛线/针织','棉 · 其它','棉']);
});

test('AI keeps compound material options whole and maps retired materials without inventing unknown ones', async () => {
  const variants = [
    {...top, fabric:['毛线/针织','马海毛/长绒毛','丝绸/丝光棉']},
    {...top, fabric:['粗毛线/针线','毛绒/针织','细毛线/针线']},
    {...top, fabric:['牛皮','麂皮','聚酯纤维','欧根纱','呢料']},
    {...top, fabric:['金属','尼龙','其他']},
    {...top, fabric:'未知', labelText:'Example M'},
  ];
  const fetchModel = async (_, options) => {
    const body=JSON.parse(options.body);
    assert.match(body.messages[0].content,/带 \/ 的名称是一个完整选项/);
    assert.equal(JSON.parse(body.messages[1].content[0].text).fabric.length,21);
    return {ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify({items:variants})}}]})};
  };
  const result=await recognize({image,categories}, {apiKey:'test',baseUrl:'https://model.test',timeout:1000},fetchModel);
  assert.deepEqual(result.items.map(i=>i.fabric),[
    '毛线/针织 · 马海毛/长绒毛 · 丝绸/丝光棉',
    '粗毛线/针线 · 毛绒/针织 · 细毛线/针线',
    '皮质 · 翻毛皮 · 涤纶 · 纱质 · 毛呢','其它',undefined
  ]);
});

test('trouser fabric follows model or user input and is never hardcoded by cut', () => {
  const {recognitionPatch} = require('../miniprogram/packages/wardrobe/utils/recognition-items');
  const item = {...pants, label:'卡其色直筒休闲裤', thickness:'适中'};
  assert.equal(recognitionPatch({}, item).fabric, undefined);
  assert.equal(recognitionPatch({}, {...item, thickness:'薄'}).fabric, undefined);
  assert.equal(recognitionPatch({}, {...item, fabric:'棉'}).fabric, '棉');
  assert.equal(recognitionPatch({fabric:'麻'}, item).fabric, undefined);
});

test('casual trousers map retired twill to other, infer missing seasons and omit sleeve length from review', async () => {
  const item = {...pants, label:'卡其色直筒休闲裤', seasons:[], fabric:'斜纹面料', sleeve:'长袖'};
  const fetchModel = async () => ({ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify({items:[item]})}}]})});
  const result = await recognize({image,categories}, {apiKey:'test',baseUrl:'https://model.test',timeout:1000}, fetchModel);
  const [draft] = result.items;
  assert.deepEqual(draft.seasons, ['春季','秋季']);
  assert.equal(draft.fabric, '其它');
  assert.equal(draft.sleeve, undefined);
  const page = {data:{draft,recognitionPreview:true,colors:[]},setData(values){Object.assign(this.data,values);}};
  actions.refreshUpload.call(page);
  assert.deepEqual(page.data.recognitionSummarySections[0].rows.map(row => row.key), ['category','season','color','length','fabric']);
  assert.ok(!page.data.uploadDetailSections[0].rows.some(row => row.key === 'sleeve'));
});

test('recognition keeps compact seasons and supplies a summer suggestion for a short-sleeved tee', async () => {
  const tee = {...top, sleeve:'短袖', seasons:[]};
  const variants = [tee, {...tee, season:'春夏秋'}, {...tee, seasons:'春季/夏季'}, {...tee, seasons:['冬季']},
    {...tee, label:'加绒T恤'}, {...tee, sleeve:'长袖'}];
  const fetchModel = async () => {
    const items = variants;
    return {ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify({items})}}]})};
  };
  const result = await recognize({image,categories}, {apiKey:'test',baseUrl:'https://model.test',timeout:1000}, fetchModel);
  assert.deepEqual(result.items.map(i=>i.seasons), [['夏季'],['春季','夏季','秋季'],['春季','夏季'],['冬季'],[],[]]);
  const {recognitionPatch} = require('../miniprogram/packages/wardrobe/utils/recognition-items');
  assert.equal(recognitionPatch({}, result.items[0]).season,'夏季');
  assert.equal(recognitionPatch({season:'春季'}, result.items[0]).season,undefined);
});

test('upload review displays and stores summer when an older endpoint omits seasons for a short-sleeved tee', async t => {
  const page = editor(t,[{...top,label:'藏青色纯棉短袖T恤',sleeve:'短袖',seasons:[]}]);
  await page.confirmPhoto();
  await page.analyzeUploadPhoto();
  assert.deepEqual(page.data.draft.seasons,['夏季']);
  assert.equal(page.data.draft.season,'夏季');
  assert.equal(page.data.uploadSeasonText,'夏');
  assert.equal(page.data.uploadDetailSections[0].rows.find(row=>row.key==='season').value,'夏季');
});
