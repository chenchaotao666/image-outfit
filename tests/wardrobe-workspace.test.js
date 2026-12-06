const test = require('node:test');
const assert = require('node:assert/strict');
const wardrobe = require('../miniprogram/shared/closet-store');
const navigation = require('../miniprogram/shared/wardrobe-navigation');

const definition = require('../miniprogram/packages/bangda/pages/bangda/workspace');

function workspace() {
  const storage = new Map();
  const copies = new Set();
  const routes = [];
  global.getCurrentPages = () => [];
  global.wx = {
    env: { USER_DATA_PATH:'wxfile://usr' },
    getStorageSync: key => structuredClone(storage.get(key)),
    setStorageSync: (key,value) => storage.set(key,structuredClone(value)),
    removeStorageSync: key => storage.delete(key),
    getWindowInfo: () => ({ statusBarHeight:24 }),
    getImageInfo: ({src,success}) => success({path:src}),
    getFileSystemManager: () => ({
      accessSync(path) { if (!copies.has(path)) throw Error('missing'); },
      unlinkSync(path) { copies.delete(path); },
      copyFile({destPath,success}) { copies.add(destPath); success(); }
    }),
    redirectTo: ({url}) => routes.push(url),
    pageScrollTo() {}, showToast() {}
  };
  const item = wardrobe.addItem({name:'蓝色上衣', image:'wxfile://usr/shirt.jpg', category:'上装'}).items[0];
  function open(entry) {
    const page = {...definition, data:structuredClone(definition.data), entry,
      setData(values) { Object.assign(this.data,values); }};
    page.showShop();
    page.enterWorkspace();
    return page;
  }
  return {open,item,routes,copies};
}
const tap = dataset => ({currentTarget:{dataset}});

test('portrait gallery saves picker bytes even when image-info and native copy fail and retains its default', async t=>{
  workspace();
  const api=require('../miniprogram/shared/account-api');
  const profile=require('../miniprogram/packages/wardrobe/pages/manager/profile-actions');
  t.mock.method(api,'cachedUser',()=> 'portrait-owner');
  const files=new Map();
  let quota=false, choice='temp/first.jpg';
  wx.chooseMedia=({success})=>success({tempFiles:[{tempFilePath:choice}]});
  wx.getImageInfo=({fail})=>fail({errMsg:'getImageInfo:fail'});
  wx.compressImage=({src,success})=>success({tempFilePath:src+'.small.jpg'});
  wx.getFileSystemManager=()=>({
    copyFile({srcPath,destPath,success,fail}){
      if(!quota)return fail({errMsg:'copyFile:fail'});
      if(!srcPath.endsWith('.small.jpg'))return fail({errMsg:'copyFile:fail storage limit exceeded'});
      files.set(destPath,srcPath);success();
    },
    readFile({filePath,success}){success({data:filePath});},
    writeFile({filePath,data,success}){files.set(filePath,data);success();},
    accessSync(path){if(!files.has(path))throw Error('missing');},unlinkSync(path){files.delete(path);}
  });
  const page={...profile,data:{},setData(patch){Object.assign(this.data,patch);},toast(text){this.notice=text;}};
  await page.addPortrait();
  const first=page.data.personPhoto;
  assert.equal(files.get(first),choice);
  quota=true;choice='temp/second.jpg';
  await page.addPortrait();
  assert.deepEqual(page.data.portraits.map(p=>p.active),[true,false]);
  assert.equal(page.data.personPhoto,first);
  assert.equal(files.get(page.data.portraits[1].path),choice+'.small.jpg');
  wx.compressImage=({fail})=>fail({errMsg:'compressImage:fail'});
  await page.addPortrait();
  assert.match(page.notice,/空间不足/);
  assert.equal(files.size,2);
});

test('selecting an outfit template fits the picked pieces by type and retains rectangular slots on remake', async () => {
  const {open,item} = workspace();
  const pants = wardrobe.addItem({name:'牛仔裤', category:'下装', image:'pants.jpg'}).items[0];
  const page = open({action:'editor',itemIds:[item.id,pants.id]});
  page.useTemplate(tap({value:13}));
  const [tee, jeans] = page.data.canvasItems;
  assert.equal(tee.garmentId,item.id);
  assert.equal(jeans.garmentId,pants.id);
  assert.ok(tee.x > jeans.x && tee.size * tee.heightRatio < jeans.size * jeans.heightRatio);
  assert.ok(page.data.showTemplate);
  page.nextOutfit();
  await page.publish();
  await page.publish(tap({album:'默认分类'}));
  const stored = wardrobe.read().looks[0];
  const restored = open({action:'remake',look:stored.id});
  for (const p of [tee,jeans]) {
    const layer = stored.layers.find(it => it.itemId === p.garmentId);
    assert.equal(layer.height,p.size * p.heightRatio);
    const reopened = restored.data.canvasItems.find(it => it.id === p.id);
    assert.deepEqual([reopened.x,reopened.y,reopened.size,reopened.heightRatio],[p.x,p.y,p.size,p.heightRatio]);
  }
});

test('studio canvas background and portrait layout survive saving and reopening the outfit', async () => {
  const {open,item} = workspace();
  const page = open({action:'editor',studio:true,item:item.id});
  assert.equal(page.data.boardColor,'transparent');
  const pose = {...page.data.canvasItems[0]};
  page.nextOutfit();
  assert.equal(page.data.sheet,'studioSave');
  page.closeSheet();
  page.clearBoardSelection({target:{id:'studio-board'}});
  assert.equal(page.data.activeItem,'');
  page.pickBackground();
  page.boardBackground(tap({color:'#2b2822'}));
  assert.equal(page.data.sheet,'canvasColor');
  assert.deepEqual(page.data.canvasItems[0],pose);
  page.closeSheet();
  page.nextOutfit();
  assert.equal(page.data.sheet,'studioSave');
  await page.saveStudioLook(tap({}));
  const look = wardrobe.read().looks[0];
  const reopened = open({action:'remake',studio:true,look:look.id});
  assert.equal(reopened.data.boardColor,'#2b2822');
  assert.equal(reopened.data.portraitBoard,true);
  reopened.boardBackground(tap({color:'transparent'}));
  await reopened.saveStudioLook(tap({}));
  assert.equal(wardrobe.read().looks[0].background,'transparent');
  const old = wardrobe.saveLook({name:'旧搭配',layers:look.layers});
  const legacy = open({action:'remake',studio:true,look:old.id});
  assert.equal(legacy.data.portraitBoard,true);
  assert.equal(legacy.data.boardColor,'transparent');
  const converted = legacy.data.canvasItems[0];
  assert.equal(converted.y,12.5 + old.layers[0].y*.75);
  assert.equal(converted.size,old.layers[0].width);
  assert.equal(converted.heightRatio,.75*old.layers[0].height/converted.size);
  await legacy.saveStudioLook(tap({}));
  const again = open({action:'remake',studio:true,look:old.id});
  assert.equal(again.data.canvasItems[0].y,converted.y);
  assert.equal(again.data.canvasItems[0].heightRatio,converted.heightRatio);
});

test('the last garment touched on the studio board or tray stays in front after reopening', async () => {
  const {open,item} = workspace();
  const pants = wardrobe.addItem({name:'牛仔裤',category:'下装',image:'pants.jpg'}).items[0];
  const shoes = wardrobe.addItem({name:'运动鞋',category:'鞋',image:'shoes.jpg'}).items[0];
  const editor = open({action:'editor',studio:true,itemIds:[item.id,pants.id,shoes.id]});
  const [shirt,jeans,sneakers] = editor.data.canvasItems;
  const order = page => page.data.canvasItems.slice().sort((a,b)=>a.z-b.z).map(piece=>piece.id);
  assert.equal(editor.data.activeItem,sneakers.id);
  assert.equal(order(editor).at(-1),shirt.id);
  editor.selectGestureItem({id:sneakers.id});
  assert.deepEqual(order(editor),[jeans.id,shirt.id,sneakers.id]);
  editor.selectCanvas(tap({id:jeans.id}));
  assert.deepEqual(order(editor),[shirt.id,sneakers.id,jeans.id]);
  editor.selectGestureItem({id:shirt.id});
  editor.clearBoardSelection({target:{id:'studio-board'}});
  assert.deepEqual(order(editor),[sneakers.id,jeans.id,shirt.id]);
  assert.deepEqual(editor.data.selected.map(p=>p.id),[shirt.id,jeans.id,sneakers.id]);
  await editor.saveStudioLook(tap({}));
  const reopened = open({action:'remake',studio:true,look:wardrobe.read().looks[0].id});
  assert.deepEqual(order(reopened),order(editor));
});

test('all fourteen templates have distinct artwork and keep repeated garments inside the canvas', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const {templates,arrangeTemplate} = require('../miniprogram/packages/bangda/utils/outfit-templates');
  const art = new Set(), layouts = new Set();
  const pieces = Array.from({length:8}, (_,i) => ({id:String(i), category:'内搭'}));
  for (const [id,slots] of templates.entries()) {
    const svg = fs.readFileSync(path.join(__dirname,'../miniprogram/packages/bangda/assets/template-' + id + '.svg'),'utf8');
    assert.match(svg, /viewBox="0 0 100 100"/);
    art.add(svg);
    const left = Math.min(...slots.map(s => s.x)), top = Math.min(...slots.map(s => s.y));
    const right = Math.max(...slots.map(s => s.x + s.width)), bottom = Math.max(...slots.map(s => s.y + s.height));
    assert.ok(Math.abs(Math.max(right - left, bottom - top) - 96) < 1e-8);
    assert.ok(Math.abs(left + right - 100) < 1e-8 && Math.abs(top + bottom - 100) < 1e-8);
    const placed = arrangeTemplate(pieces,id);
    assert.equal(new Set(placed.map(p => [p.x,p.y].join(','))).size, pieces.length);
    assert.equal(new Set(placed.map(p => p.z)).size, pieces.length);
    for (const p of placed) {
      assert.ok(p.x >= 0 && p.y >= 0 && p.size > 0 && p.heightRatio > 0);
      assert.ok(p.x + p.size <= 100 && p.y + p.size * p.heightRatio <= 100);
    }
    layouts.add(JSON.stringify(slots));
  }
  assert.equal(art.size,14);
  assert.equal(layouts.size,14);
});

test('picking pieces after a template uses its slots and keeps manually moved items in place', () => {
  const {open} = workspace();
  const page = open({action:'editor'});
  page.useTemplate(tap({value:13}));
  page.selectProducts(tap({source:'catalog'}));
  page.addProduct(tap({id:'p22'}));
  const jeans = page.data.canvasItems[0];
  assert.ok(Math.abs(jeans.x - 2) < 1e-8);
  jeans.x = 20;
  page.addProduct(tap({id:'p18'}));
  page.addProduct(tap({id:'p21'}));
  const [adjusted, first, second] = page.data.canvasItems;
  assert.equal(adjusted.x,20);
  const {templates} = require('../miniprogram/packages/bangda/utils/outfit-templates');
  const shirtSlot = templates[13].find(s => s.kind === 'tee');
  for (const shirt of [first,second]) {
    assert.ok(shirt.x >= shirtSlot.x && shirt.x + shirt.size <= shirtSlot.x + shirtSlot.width + 1e-8);
    assert.ok(shirt.y >= shirtSlot.y && shirt.y + shirt.size * shirt.heightRatio <= shirtSlot.y + shirtSlot.height + 1e-8);
  }
  assert.ok(first.x !== second.x || first.y !== second.y);
});

test('catalog matching opens the shared editor with the checked garments in selection order', () => {
  const {open, item} = workspace();
  const pants = wardrobe.addItem({name:'长裤', category:'下装', image:'pants.jpg'}).items[0];
  const host = {
    ...require('../miniprogram/packages/wardrobe/pages/manager/outfit-actions'),
    data:{screen:'catalog', selecting:true, selected:[pants.id, item.id]},
    openCommunity(entry) { this.editor = open(entry); },
    toast(message) { this.notice = message; }
  };
  host.startOutfit();
  const page = host.editor;
  assert.equal(page.data.view, 'editor');
  assert.equal(page.data.selectMode, false);
  assert.deepEqual(page.data.canvasItems.map(p => p.garmentId), [pants.id, item.id]);
  host.data.selected = [];
  host.startOutfit();
  const picker = host.editor;
  assert.equal(picker.data.librarySource, 'wardrobe');
  assert.equal(picker.data.selectMode, true);
  host.data.selected = Array.from({length:9}, (_, i) => String(i));
  host.startOutfit();
  assert.equal(host.editor, picker);
  assert.match(host.notice, /8 件/);
});

test('garment outlines fit the long side of padded shirts, pants and shoes', () => {
  const {visibleBounds} = require('../miniprogram/packages/bangda/utils/garment-bounds');
  const {frame} = require('../miniprogram/packages/bangda/pages/bangda/canvas-gesture.wxs');
  for (const [w,h,transparent] of [[54,70,false],[28,84,true],[76,32,false]]) {
    const pixels = new Uint8ClampedArray(100*100*4).fill(transparent ? 0 : 255);
    for (let y = 8; y < 8+h; y++) {
      for (let x = 10; x < 10+w; x++) {
        pixels.set(transparent ? [255,255,255,255] : [42,56,82,255],4*(y*100+x));
      }
    }
    const bounds = visibleBounds(pixels,100,100);
    assert.deepEqual(bounds,{left:0.09,top:0.07,right:(11+w)/100,bottom:(9+h)/100});
    const box = frame({...bounds,ratio:1},1.4);
    const expectedSide = (Math.max(w,h)+2)/100;
    assert.ok(Math.abs(box.width-expectedSide)<1e-8);
    assert.ok(Math.abs(box.height*1.4-expectedSide)<1e-8);
    assert.ok(box.left <= bounds.left+1e-8 && box.left+box.width >= bounds.right-1e-8);
    assert.ok(box.top <= (0.2+bounds.top)/1.4+1e-8 && box.top+box.height >= (0.2+bounds.bottom)/1.4-1e-8);
  }
});

test('resizing a fitted drag frame keeps its top left corner fixed', () => {
  const gesture = require('../miniprogram/packages/bangda/pages/bangda/canvas-gesture.wxs');
  const state = {}, ownerState = {}, edits = [];
  const piece = {getState:()=>state, getDataset:()=>({active:true}), setStyle(){}};
  const canvas = {getComputedStyle:()=>({width:'400px',height:'400px'})};
  const owner = {getState:()=>ownerState, selectComponent:s=>s==='.bd-canvas'?canvas:piece,
    callMethod:(_,p)=>edits.push(p)};
  gesture.syncPose('10,15,40,1.5',null,owner,piece);
  const f = {left:0.2,top:0.25,width:0.5,height:1/3};
  gesture.start({...tap({id:'shirt',index:0,resize:true,frame:f}),touches:[{identifier:1,clientX:0,clientY:0}]},owner);
  gesture.end({type:'touchend',touches:[],changedTouches:[{identifier:1,clientX:20,clientY:20}]},owner);
  assert.deepEqual(edits,[{id:'shirt',x:8,y:11.25,size:50}]);
});

test('the corner handle turns and scales around the visible garment on a portrait board', () => {
  const gesture = require('../miniprogram/packages/bangda/pages/bangda/canvas-gesture.wxs');
  const state = {}, ownerState = {}, edits = [];
  let garmentStyle, controlStyle;
  const piece = {getState:()=>state, getDataset:()=>({active:true}), setStyle:style=>{garmentStyle=style;}};
  const nodes = {
    '.bd-canvas':{getComputedStyle:()=>({width:'300px',height:'400px'})},
    '#canvas-piece-0':piece, '#canvas-controls-0':{setStyle:style=>{controlStyle=style;}}
  };
  const owner = {getState:()=>ownerState, selectComponent:key=>nodes[key], callMethod:(_,pose)=>edits.push(pose)};
  const point = (clientX,clientY)=>({identifier:1,clientX,clientY});
  const frame = {left:.25,top:.125,width:.5,height:.5};
  gesture.syncPose('10,20,40,1,0',null,owner,piece);
  gesture.start({...tap({id:'pants',index:0,resize:true,turn:true,frame}),touches:[point(120,180)]},owner);
  gesture.move({touches:[point(30,185)]},owner);
  assert.deepEqual(controlStyle,garmentStyle);
  assert.equal(garmentStyle.transform,'rotate(90deg)');
  assert.deepEqual(edits,[]);
  gesture.end({type:'touchend',touches:[],changedTouches:[point(30,185)]},owner);
  assert.equal(edits.length,1);
  assert.equal(edits[0].angle,90);
  for (const [key,value] of Object.entries({size:60,x:-10,y:5})) assert.ok(Math.abs(edits[0][key]-value)<1e-8);
  const metrics = {ratio:1,left:.125,right:.625,top:0,bottom:1};
  assert.equal(gesture.frame(metrics,1,true,true).left,.375);
});

test('canvas drag follows the finger locally and sends only the final pose to the editor', () => {
  const gestures = require('../miniprogram/packages/bangda/pages/bangda/canvas-gesture.wxs');
  const pieceState = {};
  const ownerState = {};
  let style;
  const edits = [];
  let measurements = 0;
  const piece = {
    getState: () => pieceState,
    getDataset: () => ({active:true}),
    setStyle(patch) {
      style = patch;
      assert.ok(parseFloat(style.width) > 0 && parseFloat(style.height) > 0);
    }
  };
  const canvas = { getComputedStyle() { measurements++; return {width:'400px', height:'200px'}; } };
  const owner = {
    getState: () => ownerState,
    selectComponent: selector => selector === '.bd-canvas' ? canvas : piece,
    callMethod: (name, args) => { assert.equal(name, 'commitCanvasPose'); edits.push(args); }
  };
  const point = (clientX, clientY) => ({identifier:1, clientX, clientY});
  const start = resize => gestures.start({...tap({id:'shirt',index:1,resize}), touches:[point(0,0)]}, owner);
  gestures.syncPose('15,25,25', undefined, owner, piece);
  start(false);
  for (let i = 1; i <= 60; i++) gestures.move({touches:[point(i,i)]}, owner);
  assert.deepEqual(pieceState.pose, {x:30, y:55, size:25});
  assert.deepEqual(style, {left:'30%', top:'55%', width:'25%', height:'25%'});
  assert.deepEqual(edits, []);
  gestures.end({type:'touchend', touches:[], changedTouches:[point(-80,200)]}, owner);
  assert.deepEqual(edits, [{id:'shirt', x:-5, y:125, size:25}]);
  const patches = [];
  definition.commitCanvasPose.call({
    data:{canvasItems:[{id:'pants'}, {id:'shirt', x:15, y:25, size:25}]},
    setData: patch => patches.push(patch)
  }, edits[0]);
  assert.deepEqual(patches, [{'canvasItems[1].x':-5, 'canvasItems[1].y':125}]);
  start(true);
  gestures.move({touches:[point(400,0)]}, owner);
  gestures.end({type:'touchcancel', touches:[], changedTouches:[]}, owner);
  assert.deepEqual(edits[1], {id:'shirt', x:-5, y:125, size:125});
  assert.equal(measurements, 2);
  gestures.syncPose('7,9,36', '-5,125,125', owner, piece);
  assert.equal(style.width, '36%');
  assert.deepEqual(pieceState.pose, {x:7, y:9, size:36});
});

test('zoom keeps the crop anchored and the tray can retrieve a fully off-canvas item', () => {
  const item = {id:'shirt', x:-20, y:80, size:125, z:1};
  const updates = [];
  const editor = {data:{activeItem:item.id, canvasItems:[item]}, setData:patch => updates.push(patch)};
  definition.transform.call(editor, tap({action:'zoom'}));
  assert.deepEqual(updates.pop(), {'canvasItems[0].size':130});
  definition.selectCanvas.call(editor, tap({id:item.id}));
  assert.deepEqual(updates.pop(), {activeItem:item.id});
  item.x = -140;
  definition.selectCanvas.call(editor, tap({id:item.id}));
  assert.deepEqual(updates.pop(), {activeItem:item.id, 'canvasItems[0].x':-12.5, 'canvasItems[0].y':-12.5});
});

test('all five bottom menu items share one page and the community panel survives repeated switches', async () => {
  const { open } = workspace();
  let host, component;
  global.Page = value => { host = value; };
  global.Component = value => { component = value; };
  require('../miniprogram/packages/wardrobe/pages/manager/index');
  require('../miniprogram/packages/bangda/pages/bangda/panel');
  const panel = { ...open({tab:'shop'}), ...component.methods, mounted:true };
  panel.data.accountReady = true;
  const page = { ...host, route:navigation.wardrobePage.slice(1), options:{},
    data:structuredClone(host.data), communityReady:true,
    setData(update) {
      Object.assign(this.data, update);
      if ('communityEntry' in update) component.observers.destination.call(panel, update.communityEntry);
    } };
  page.showWardrobe({});
  page.data.accountReady = true;
  global.getCurrentPages = () => [page];
  for (const method of ['navigateTo','redirectTo','navigateBack','switchTab','reLaunch']) {
    wx[method] = () => assert.fail('bottom menu used ' + method);
  }
  for (const tab of ['home','closet','analysis','mine','inspiration','analysis','home','closet']) {
    await navigation.openTab(tab);
    assert.equal(page.data.communityEntry?.tab || page.data.tab, tab);
    if (page.data.communityEntry) assert.equal(panel.data.tab, tab);
  }
  page.data.detail = {id:'a'};
  page.createWithItem();
  assert.equal(panel.data.view,'editor');
  assert.equal(page.data.communityEntry.action,'editor');
  page.exitCommunity();
  assert.equal(page.data.communityEntry,null);
  assert.equal(page.data.tab,'closet');
  delete global.Component;
});

test('wardrobe picker filters by the user’s categories and keeps selections across filters and tabs', () => {
  const {open} = workspace();
  wardrobe.update(state => {
    state.categories[0].hidden = true;
    state.categories.push({id:'custom',name:'通勤',children:['针织']});
  });
  const piece = wardrobe.addItem({name:'米白开衫',category:'通勤',subcategory:'针织',image:'knit.jpg'}).items[0];
  const page = open({action:'editor'});
  assert.ok(!page.data.ownedCategories.some(group => group.hidden));
  page.chooseOwnedCategory(tap({name:'通勤'}));
  page.chooseOwnedChild(tap({name:'针织'}));
  assert.deepEqual(page.data.visible.map(p => p.garmentId),[piece.id]);
  page.addProduct(tap({id:'closet:' + piece.id}));
  page.chooseOwnedCategory(tap({name:'下装'}));
  assert.deepEqual(page.data.visible,[]);
  page.selectProducts(tap({}));
  page.selectProducts(tap({source:'wardrobe'}));
  page.search({detail:{value:'针织'}});
  assert.deepEqual(page.data.visible.map(p => [p.garmentId,p.selected]),[[piece.id,true]]);
  page.confirmProducts();
  assert.deepEqual(page.data.canvasItems.map(p => p.garmentId),[piece.id]);
});

test('try-on sends all canvas pieces, including layered tops and shoes, in automatic mode', async t => {
  const {open,item} = workspace();
  const page = open({action:'editor',item:item.id});
  const photos=['shirt','shoe','top','bag'].map(value=>'data:image/jpeg;base64,'+Buffer.from(value).toString('base64'));
  page.setData({canvasItems:[{...page.data.canvasItems[0],image:photos[0],z:1},{id:'b',category:'鞋子',image:photos[1],z:2},{id:'t',category:'内搭',image:photos[2],z:3},{id:'bag',category:'包',title:'棕色单肩包',image:photos[3],z:4}],selected:[{id:'hidden',category:'裤装'}]});
  page.openFitting();
  assert.equal(page.data.fittingModel,'custom');
  page.fittingModelChange(tap({model:'auto'}));
  const api = require('../miniprogram/shared/account-api');
  t.mock.method(api,'session',async()=>({userId:'owner'}));
  const post = t.mock.method(api,'call',async()=>{throw Error('test response');});
  await page.generateFitting();
  const items=post.mock.calls[0].arguments[2].items;
  assert.deepEqual(items.map(i=>[i.imageIndex,i.category]),[[0,'上装'],[1,'鞋子'],[2,'内搭'],[3,'包']]);
  assert.equal(items[3].name,'棕色单肩包');
  assert.deepEqual(post.mock.calls[0].arguments,['/wardrobe/try-on','POST',{model:'auto',images:photos,items},'owner']);
  page.setData({tryOnId:'photo',tryOnPieceIds:['t']});
  page.removeCanvas(tap({id:'b'}));
  assert.equal(page.data.tryOnId,'photo');
  page.removeCanvas(tap({id:'t'}));
  assert.equal(page.data.tryOnId,'');
});

test('an attached try-on reopens from the preview and from a saved outfit', async t => {
  const {open, item} = workspace();
  const page = open({action:'editor', item:item.id});
  const piece = page.data.canvasItems[0];
  const api = require('../miniprogram/shared/account-api');
  const calls = t.mock.method(api, 'call', async () => ({}));
  page.openFitting();
  page.setData({fittingResult:{id:'saved-image', image:'preview.jpg', pieceIds:[piece.id]}});
  await page.attachFitting();
  page.nextOutfit();
  assert.equal(page.data.showLookFitting, false);
  page.switchLookView(tap({view:'fitting'}));
  assert.equal(page.data.showLookFitting, true);
  page.back();
  page.nextOutfit();
  assert.equal(page.data.showLookFitting, false);
  page.back();
  page.openFitting();
  assert.equal(page.data.fittingResult.image, 'preview.jpg');
  await page.attachFitting();
  page.setData({canvasItems:[{...piece, x:piece.x + 10}]});
  page.openFitting();
  assert.equal(page.data.fittingResult.id, 'saved-image');

  const look = wardrobe.saveLook({layers:[{itemId:item.id, image:item.image}], tryOnId:'saved-image'}, '默认分类');
  const remake = open({action:'remake', look:look.id});
  remake.openFitting();
  assert.equal(remake.data.fittingResult.id, 'saved-image');
  remake.openFittingSettings();
  remake.setData({accountReady:true});
  wx.navigateTo = () => {};
  remake.openFittingPortraits();
  t.mock.method(require('../miniprogram/shared/person-photo'),'savedPhoto',()=> 'replacement.jpg');
  remake.onShow();
  assert.equal(remake.data.fittingPersonPhoto, 'replacement.jpg');
  assert.equal(remake.awaitingPortrait, false);
  assert.equal(remake.data.sheet, 'fitting');
  assert.equal(remake.data.tryOnId, 'saved-image');
  assert.equal(remake.data.fittingResult, null);
  remake.changeFitting();
  assert.equal(remake.data.fittingResult, null);
  remake.closeSheet();
  remake.openFitting();
  assert.equal(remake.data.fittingResult.id, 'saved-image');
  await remake.attachFitting();
  assert.equal(remake.data.sheet, '');
  assert.deepEqual(calls.mock.calls.map(call => call.arguments[0]), ['/wardrobe/try-on/saved-image/attach']);
  remake.removeCanvas(tap({id:remake.data.canvasItems[0].id}));
  remake.openFitting();
  assert.equal(remake.data.fittingResult, null);
});

test('custom model photos persist per account across editors and are sent only for custom try-on', async t => {
  const {open, item, copies} = workspace();
  const page = open({action:'editor', item:item.id});
  const garment = 'data:image/jpeg;base64,c2hpcnQ=';
  page.setData({canvasItems:[{id:'shirt', image:garment, z:1}]});
  const api = require('../miniprogram/shared/account-api');
  let owner = 'owner';
  t.mock.method(api,'cachedUser',() => owner);
  t.mock.method(api,'session',async () => ({userId:owner}));
  const post = t.mock.method(api,'call',async () => { throw Error('stop after submission'); });
  page.openFitting();
  page.fittingModelChange(tap({model:'custom'}));
  await page.generateFitting();
  assert.equal(post.mock.callCount(), 0);
  let path = 'first.jpg';
  wx.chooseMedia = ({success,fail}) => path ? success({tempFiles:[{tempFilePath:path}]}) : fail({errMsg:'chooseMedia:fail cancel'});
  const fs = wx.getFileSystemManager();
  wx.getFileSystemManager = () => ({...fs,readFile({filePath,success}) {
    assert.ok(copies.has(filePath));
    success({data:'/9j/AAAA'});
  }});
  await page.chooseFittingPhoto();
  const first = page.data.fittingPersonPhoto;
  assert.ok(copies.has(first));
  path = '';
  await page.chooseFittingPhoto();
  assert.equal(page.data.fittingPersonPhoto,first);
  path = 'second.jpg';
  await page.chooseFittingPhoto();
  const second = page.data.fittingPersonPhoto;
  assert.ok(copies.has(second));
  assert.ok(!copies.has(first));
  assert.equal(post.mock.callCount(), 0);
  await page.generateFitting();
  assert.deepEqual(post.mock.calls[0].arguments[2], {model:'custom',images:[garment],personPhoto:'data:image/jpeg;base64,/9j/AAAA'});
  page.fittingModelChange(tap({model:'auto'}));
  await page.generateFitting();
  assert.deepEqual(post.mock.calls[1].arguments[2], {model:'auto',images:[garment]});
  const next = open({action:'editor',item:item.id});
  next.openFitting();
  assert.equal(next.data.fittingModel,'auto');
  next.fittingModelChange(tap({model:'custom'}));
  assert.equal(next.data.fittingPersonPhoto, second);
  owner = 'another-account';
  await next.generateFitting();
  assert.equal(post.mock.callCount(), 2);
  next.openFitting();
  assert.equal(next.data.fittingPersonPhoto,'');
  assert.equal(next.data.fittingModel,'custom');
  next.fittingModelChange(tap({model:'male'}));
  next.startEditor();
  next.openFitting();
  assert.equal(next.data.fittingModel,'custom');
  owner = 'owner';
  next.openFitting();
  assert.equal(next.data.fittingPersonPhoto,second);
  assert.equal(next.data.fittingModel,'custom');
  next.removeFittingPhoto();
  next.openFitting();
  assert.equal(next.data.fittingPersonPhoto,'');
  assert.equal(next.data.fittingModel,'custom');
  assert.ok(!copies.has(second));
  await next.generateFitting();
  assert.equal(post.mock.callCount(), 2);
  next.fittingModelChange(tap({model:'auto'}));
  next.startEditor();
  next.openFitting();
  assert.equal(next.data.fittingModel,'auto');
});

test('removing a canvas layer keeps its tray item until the tray removes it', () => {
  const {open,item} = workspace();
  const page = open({action:'editor',item:item.id});
  const id = page.data.selected[0].id;
  page.removeCanvas(tap({id}));
  assert.deepEqual(page.data.canvasItems,[]);
  assert.deepEqual(page.data.selected.map(p=>p.id),[id]);

  page.selectProducts(tap({}));
  page.addProduct(tap({id:'p0'}));
  page.confirmProducts();
  assert.deepEqual(page.data.canvasItems.map(p=>p.id),['p0']);
  page.selectCanvas(tap({id}));
  assert.deepEqual(page.data.canvasItems.map(p=>p.id),['p0',id]);
  page.removeSelected(tap({id}));
  assert.deepEqual(page.data.canvasItems.map(p=>p.id),['p0']);
  assert.deepEqual(page.data.selected.map(p=>p.id),['p0']);

  page.removeCanvas(tap({id:'p0'}));
  page.removeSelected(tap({id:'p0'}));
  assert.deepEqual(page.data.selected,[]);
  assert.ok(wardrobe.read().items.some(p=>p.id===item.id));
});

test('the shared editor preserves owned and catalog layers when selecting, saving and reopening a look', async () => {
  const {open,item,routes,copies} = workspace();
  const page = open({action:'editor',item:item.id});
  Object.assign(page.data.canvasItems[0], {x:-17, y:-8, size:135});
  page.selectProducts(tap({}));
  assert.ok(page.data.visible.some(p => p.id === 'p0'));
  page.addProduct(tap({id:'p0'}));
  page.selectProducts(tap({source:'wardrobe'}));
  assert.deepEqual(page.data.visible.map(p => p.garmentId),[item.id]);
  page.confirmProducts();
  assert.equal(page.data.canvasItems[0].x,-17);
  page.nextOutfit();
  assert.equal(page.data.outfitOccasion,'都市休闲');
  page.chooseOutfitOccasion(tap({occasion:'旅行度假'}));
  page.setData({outfitTitle:'周末搭配',note:'蓝色上衣'});
  await page.publish();
  assert.deepEqual(page.data.outfitAlbums,['默认分类','自建搭配']);
  assert.equal(page.data.sheet,'save-outfit-album');
  page.closeSheet();
  assert.equal(wardrobe.read().looks.length,0);
  wardrobe.update(s => s.outfitAlbums.push('周末'));
  await page.publish();
  assert.deepEqual(page.data.outfitAlbums,['默认分类','自建搭配','周末']);
  await Promise.all([page.publish(tap({album:'周末'})),page.publish(tap({album:'周末'}))]);
  assert.equal(routes.at(-1),navigation.wardrobePage + '?tab=inspiration');
  const looks = wardrobe.read().looks;
  assert.equal(looks.length,1);
  const [look] = looks;
  assert.equal(look.favorite,true);
  assert.equal(look.album,'周末');
  assert.equal(look.occasion,'旅行度假');
  assert.equal(look.layers[0].itemId,item.id);
  assert.ok(copies.has(look.layers[1].image));
  assert.equal(look.layers[1].productId,'p0');
  const remake = open({action:'remake',look:look.id});
  const {x, y, size} = remake.data.canvasItems[0];
  assert.deepEqual({x, y, size}, {x:-17, y:-8, size:135});
  remake.nextOutfit();
  assert.equal(remake.data.outfitTitle,'周末搭配');
  assert.equal(remake.data.note,'蓝色上衣');
  assert.equal(remake.data.outfitOccasion,'旅行度假');
  wardrobe.schedule('2026-11-25',look.id);
  remake.setData({outfitTitle:'改好的搭配'});
  await remake.publish();
  remake.closeSheet();
  assert.equal(wardrobe.read().looks[0].album,'周末');
  await remake.publish();
  await remake.publish(tap({album:'自建搭配'}));
  const moved = wardrobe.read();
  assert.deepEqual(moved.looks.map(l => [l.id,l.name,l.album,l.createdAt]),
    [[look.id,'改好的搭配','自建搭配',look.createdAt]]);
  assert.equal(moved.calendar[0].lookId,look.id);
  const sameAlbum = open({action:'remake',look:look.id});
  sameAlbum.nextOutfit();
  await sameAlbum.publish();
  await sameAlbum.publish(tap({album:'自建搭配'}));
  assert.deepEqual(wardrobe.read().looks.map(l => l.id),[look.id]);
});

test('outfit collection filters by album and occasion, moves selected looks and confirms deletion', () => {
  workspace();
  const make = (occasion, album) => wardrobe.saveLook({name:occasion,occasion,layers:[{image:'shirt.jpg'}]},album);
  const a = make('都市休闲','默认分类'), b = make('都市休闲','默认分类'), c = make('精致社交','默认分类');
  wardrobe.schedule('2026-11-23',a.id);
  wardrobe.schedule('2026-11-24',c.id);
  const page = {...require('../miniprogram/packages/wardrobe/pages/manager/collection-actions'),
    data:{state:wardrobe.read(),outfitGroups:[{name:'默认分类', looks:[a,b,c]}]},
    setData(values){Object.assign(this.data,values);},go(screen){this.setData({screen});},toast(){},
    persist(fn){this.data.state=wardrobe.update(fn);this.refreshCollection();return true;}};
  page.openCollection();
  page.openCollectionOccasions();
  page.setData({draftCollectionOccasion:'都市休闲'});
  page.applyCollectionOccasion();
  assert.deepEqual(page.data.collectionCards.map(l=>l.id),[b.id,a.id]);
  page.toggleCollectionSelection();
  for (const look of [a,b]) page.tapCollectionItem(tap({id:look.id}));
  page.moveCollectionItems(tap({name:'自建搭配'}));
  assert.equal(page.data.collectionCount,0);
  assert.deepEqual(page.data.collectionCards,[]);
  page.chooseCollectionAlbum(tap({name:'自建搭配'}));
  assert.deepEqual(page.data.collectionCards.map(l=>l.id),[b.id,a.id]);
  assert.equal(wardrobe.read().calendar.length,2);
  page.toggleCollectionSelection();
  page.tapCollectionItem(tap({id:a.id}));
  wx.showModal = options => options.success({confirm:false});
  page.deleteCollectionItems();
  assert.equal(wardrobe.read().looks.length,3);
  wx.showModal = options => options.success({confirm:true});
  page.deleteCollectionItems();
  assert.deepEqual(wardrobe.read().looks.map(l=>l.id),[c.id,b.id]);
  assert.deepEqual(wardrobe.read().calendar.map(entry=>entry.lookId),[c.id]);
});

test('the shared collection manages inspiration photos separately from looks and schedules', () => {
  workspace();
  const look = wardrobe.saveLook({name:'搭配',layers:[{image:'shirt.jpg'}]}, '默认分类');
  wardrobe.schedule('2026-11-23', look.id);
  wardrobe.update(state => {
    state.albums.push('灵感相册');
    state.inspirations.push({id:look.id, album:'默认分类', image:'first.jpg'},
      {id:'other', album:'默认分类', image:'second.jpg'});
  });
  const page = {...require('../miniprogram/packages/wardrobe/pages/manager/outfit-actions'),
    ...require('../miniprogram/packages/wardrobe/pages/manager/collection-actions'),
    data:{state:wardrobe.read(), inspirationTab:'灵感'},
    setData(values){Object.assign(this.data, values);}, go(screen){this.setData({screen});}, toast(){},
    persist(fn){this.data.state = wardrobe.update(fn); this.refreshCollection(); return true;}};
  page.openCollection();
  assert.deepEqual(page.data.collectionAlbums, ['默认分类','灵感相册']);
  page.tapCollectionItem(tap({id:look.id}));
  assert.equal(page.data.photo.image, 'first.jpg');
  page.setData({sheet:'', collectionOccasion:'旅行度假'});
  page.refreshCollection();
  assert.deepEqual(page.data.collectionCards.map(photo => photo.id), [look.id,'other']);
  page.toggleCollectionSelection();
  page.tapCollectionItem(tap({id:look.id}));
  page.moveCollectionItems(tap({name:'灵感相册'}));
  assert.deepEqual(page.data.collectionCards.map(photo => photo.id), ['other']);
  page.chooseCollectionAlbum(tap({name:'灵感相册'}));
  assert.deepEqual(page.data.collectionCards.map(photo => photo.id), [look.id]);
  page.toggleCollectionSelection();
  page.tapCollectionItem(tap({id:look.id}));
  wx.showModal = options => options.success({confirm:false});
  page.deleteCollectionItems();
  assert.equal(wardrobe.read().inspirations.length, 2);
  wx.showModal = options => options.success({confirm:true});
  page.deleteCollectionItems();
  const state = wardrobe.read();
  assert.deepEqual(state.inspirations.map(photo => photo.id), ['other']);
  assert.deepEqual(state.looks.map(item => [item.id, item.album]), [[look.id,'默认分类']]);
  assert.deepEqual(state.calendar.map(entry => entry.lookId), [look.id]);
  page.setData({inspirationTab:'收藏'});
  page.openCollection();
  assert.deepEqual(page.data.collectionAlbums, state.outfitAlbums);
  assert.equal(page.data.collectionOccasion, '');
  assert.equal(page.data.collectionSelecting, false);
});

test('studio save sheet retains flipped canvas pieces when reopening the same outfit', async () => {
  const {open,item}=workspace();
  const p=open({action:'editor',studio:true,itemIds:[item.id]});
  assert.equal(p.data.canvasItems[0].size,80);
  const piece=p.data.canvasItems[0];
  const updates=p.setData.bind(p);
  p.setData=patch=>{
    for(const [key,value] of Object.entries(patch)){
      const match=/^canvasItems\[(\d+)\]\.(\w+)$/.exec(key);
      if(match)p.data.canvasItems[Number(match[1])][match[2]]=value;else updates({[key]:value});
    }
  };
  p.chooseOutfitOccasion(tap({occasion:'逛街'}));p.transform(tap({action:'flip'}));p.commitCanvasPose({...piece,angle:32});p.nextOutfit();
  assert.equal(p.data.sheet,'studioSave');assert.equal(p.data.view,'editor');
  await p.saveStudioLook(tap({}));
  const look=wardrobe.read().looks[0];assert.equal(look.layers[0].flipped,true);assert.equal(look.layers[0].itemId,item.id);
  const reopened=open({action:'remake',studio:true,look:look.id});
  assert.equal(reopened.data.canvasItems[0].flipped,true);assert.ok(piece.flipped);assert.equal(look.layers[0].angle,32);assert.equal(reopened.data.canvasItems[0].angle,32);assert.equal(reopened.data.outfitOccasion,'逛街');
});


test('two fingers rotate and scale the collage without snapping when a finger lifts', () => {
  const gesture=require('../miniprogram/packages/bangda/pages/bangda/canvas-gesture.wxs');
  const state={}, local={}, commits=[];
  const piece={getState:()=>state,getDataset:()=>({active:true}),setStyle(){}};
  const canvas={getComputedStyle:()=>({width:'400px',height:'400px'})};
  const owner={getState:()=>local,selectComponent:s=>s==='.bd-canvas'?canvas:piece,callMethod:(name,p)=>commits.push(p)};
  const pt=(identifier,clientX,clientY)=>({identifier,clientX,clientY});
  const first=pt(1,150,200),second=pt(2,250,200);
  gesture.syncPose('25,25,50,1,0',null,owner,piece);
  gesture.start({...tap({id:'shirt',index:0}),touches:[first]},owner);
  gesture.start({...tap({id:'shirt',index:0}),touches:[first,second]},owner);
  const a=pt(1,200,100),b=pt(2,200,300);
  gesture.move({touches:[a,b]},owner);
  assert.deepEqual(state.pose,{x:0,y:0,size:100,angle:90});
  gesture.end({type:'touchend',touches:[a],changedTouches:[b]},owner);
  gesture.end({type:'touchend',touches:[],changedTouches:[pt(1,220,100)]},owner);
  assert.deepEqual(commits,[{id:'shirt',x:5,y:0,size:100,angle:90}]);
});

test('export rotates and mirrors a piece around its displayed center', () => {
  const draw=require('../miniprogram/shared/draw-look-piece');
  const ops=[],ctx=Object.fromEntries(['save','translate','rotate','scale','drawImage','restore'].map(k=>[k,(...args)=>ops.push([k,...args])]));
  draw(ctx,'asset',{angle:90,flipped:true},10,20,80,40);
  assert.deepEqual(ops,[['save'],['translate',50,40],['rotate',Math.PI/2],['scale',-1,1],['drawImage','asset',-40,-20,80,40],['restore']]);
});

test('studio canvas opens the new wardrobe picker and commits only confirmed selection changes', () => {
  const {open,item} = workspace();
  const extra = wardrobe.addItem({name:'长裤',image:'pants.jpg',category:'下装'}).items.find(p=>p.id!==item.id);
  const page = open({action:'editor',studio:true,item:item.id});
  const first = {...page.data.canvasItems[0],x:19,y:12,angle:35,flipped:true,z:7};
  page.setData({canvasItems:[first],tryOnId:'already-generated'});
  let route,initial;
  wx.navigateTo = options => {route=options;options.success({eventChannel:{emit:(event,data)=>{initial=data;}}});};
  page.selectProducts(tap({source:'wardrobe'}));
  assert.match(route.url,/picker=canvas/);
  assert.deepEqual(initial.ids,[item.id]);
  assert.equal(page.data.selectMode,false);
  assert.deepEqual(page.data.canvasItems,[first]);
  route.events.canvasSelection([item.id]);
  assert.equal(page.data.tryOnId,'already-generated');
  route.events.canvasSelection([item.id,extra.id,extra.id]);
  assert.deepEqual(page.data.canvasItems[0],first);
  assert.equal(page.data.canvasItems.length,2);
  assert.equal(page.data.tryOnId,'');
  route.events.canvasSelection([]);
  assert.deepEqual(page.data.canvasItems,[]);
  assert.deepEqual(page.data.selected,[]);
});
test('grid template renders empty guides again when a piece moves out of its cell', () => {
  const {arrangeTemplate,gridGuides}=require('../miniprogram/packages/bangda/utils/outfit-templates');
  for(const layout of [0,1]){
    const pieces=arrangeTemplate([{id:'one'}],layout);
    const guides=gridGuides(layout,pieces);
    assert.equal(guides.filter(c=>c.occupied).length,1);
    const empty=guides.find(c=>!c.occupied);
    const moved=gridGuides(layout,[{x:empty.x,y:empty.y,size:empty.width,heightRatio:empty.height/empty.width}]);
    assert.equal(moved[empty.index].occupied,true);
    assert.equal(moved[guides.find(c=>c.occupied).index].occupied,false);
  }
});
