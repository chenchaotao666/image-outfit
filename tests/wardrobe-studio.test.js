const test = require('node:test');
const assert = require('node:assert/strict');
const model = require('../miniprogram/packages/wardrobe/pages/manager/studio-model');
const { suggest } = require('../server/wardrobe/stylist');

test('retired fabrics use the new choices in details, filters and the editor without mutating saved data', () => {
  const actions=require('../miniprogram/packages/wardrobe/pages/manager/studio-actions');
  const saved={id:'old',fabric:'牛皮 · 针织 · 金属'};
  const items=model.catalog({items:[saved],looks:[],calendar:[]});
  assert.equal(items[0].fabric,'皮质 · 毛线/针织 · 其它');
  assert.equal(saved.fabric,'牛皮 · 针织 · 金属');
  assert.equal(model.filter(items,{fabric:['皮质']}).length,1);
  assert.equal(model.describe(saved).flatMap(s=>s.rows).find(r=>r.key==='fabric').value,items[0].fabric);
  const page={data:{detail:saved,studioItems:[saved],categories:[]},setData(v){Object.assign(this.data,v);}};
  actions.editAttribute.call(page,{currentTarget:{dataset:{key:'fabric'}}});
  assert.deepEqual(page.data.attributeOptions.map(o=>o.name),['棉','麻','牛仔','皮质','涤纶','蕾丝','翻毛皮','漆皮','皮草','雪纺','毛线/针织','马海毛/长绒毛','圈圈毛','纱质','毛呢','羊绒','丝绸/丝光棉','粗毛线/针线','毛绒/针织','细毛线/针线','其它']);
  assert.deepEqual(page.data.attributeOptions.filter(o=>o.on).map(o=>o.name),['皮质','毛线/针织','其它']);
});

test('wardrobe groups legacy garments and counts distinct wearing days', () => {
  const [coat, dress] = model.catalog({
    items: [
      {id:'one', category:'内搭', wornDates:['2026-11-28']},
      {id:'two', category:'内搭', subcategory:'连衣裙'}
    ],
    looks: [
      {id:'a', layers:[{itemId:'one'}, {itemId:'one'}]},
      {id:'b', layers:[{itemId:'one'}]}
    ],
    calendar: [
      {lookId:'a', date:'2026-11-28'}, {lookId:'b', date:'2026-11-28'},
      {lookId:'a', date:'2026-11-29'}
    ]
  }, '2026-11-29');
  assert.equal(coat.family, '上装');
  assert.equal(coat.lookCount, 2);
  assert.equal(coat.wearCount, 2);
  assert.equal(coat.lastWorn, '2026-11-29');
  assert.equal(coat.wornToday, true);
  assert.equal(dress.wornToday, false);
  assert.equal(dress.family, '裙装');
  assert.equal(dress.wearCount, 0);
});

test('wear button can undo and restore today for one piece of a scheduled look', () => {
  const actions=require('../miniprogram/packages/wardrobe/pages/manager/studio-actions');
  const today=model.dateKey(), earlier='2020-01-01';
  const item={id:'top',wornDates:[earlier,today]};
  const state={items:[item,{id:'skirt'}],looks:[{id:'look',layers:[{itemId:'top'},{itemId:'skirt'}]}],calendar:[{lookId:'look',date:today}]};
  const page={data:{state,detail:item},updateGarment(patch){Object.assign(item,patch);return true;},toast(){}};
  actions.wearGarment.call(page);
  const [top,skirt]=model.catalog(state,today);
  assert.equal(top.lastWorn,earlier);
  assert.equal(top.wearCount,1);
  assert.equal(top.wornToday,false);
  assert.equal(skirt.wornToday,true);
  actions.wearGarment.call(page);
  assert.equal(model.catalog(state,today)[0].wearCount,2);
  assert.deepEqual(item.skippedLookDates,[]);
});

test('closet combines text, category, fabric, season filters and ignores legacy review flags', () => {
  const top = {id:'a', name:'海蓝衬衣', family:'上装', subcategory:'衬衫', color:'蓝色',
    seasons:['夏季', '秋季'], fabric:'棉 · 麻', needsReview:true, price:80};
  const cheaper = {...top, id:'b', season:'四季', seasons:[], price:50};
  const other = {...top, id:'c', needsReview:false};
  const filters = {category:['外套','衬衫'], season:['夏季'], fabric:['麻'], review:true, sort:'价格低→高'};
  assert.deepEqual(model.filter([top, cheaper, other], filters, '海蓝').map(item=>item.id), ['b','a','c']);
  assert.deepEqual(model.filter([top], {...filters, color:['白色']}), []);
});

test('stylist recommends unique wardrobe IDs and sends only garment attributes', async () => {
  const items = [{id:'owned', name:'衬衫', image:'local-file'}, {id:'second', name:'长裤'}];
  const config = {apiKey:'test', baseUrl:'https://example.invalid', model:'test', timeout:1000};
  const result = await suggest({items, question:'周一通勤穿什么？'}, config, async (_, request) => {
    const body = JSON.parse(request.body);
    const payload = JSON.parse(body.messages.at(-1).content);
    assert.deepEqual(payload.wardrobe.map(item=>item.id), ['owned','second']);
    assert.equal('image' in payload.wardrobe[0], false);
    const content = JSON.stringify({reply:'衬衫配长裤。', itemIds:['unavailable','second','second','owned']});
    return {ok:true, json:async()=>({choices:[{message:{content}}]})};
  });
  assert.deepEqual(result, {reply:'衬衫配长裤。', itemIds:['second','owned']});
});

const studio = require('../miniprogram/packages/wardrobe/pages/manager/studio-actions');
test('stylist resolves structured picks by ID or unique exact name, and omits ambiguous and missing garments', async()=>{
  const items=[{id:'a',name:'蓝色T恤'},{id:'b',name:'黑色西裤'},{id:'c',name:'腰带'},{id:'d',name:'腰带'}];
  const pieces=[{id:'a'},{id:'unknown',name:'黑色西裤'},{name:'腰带'},{name:'外套'},{id:'a'}];
  const {itemIds}=await suggest({items,question:'搭配今天'}, {apiKey:'test',baseUrl:'https://example.invalid',timeout:500},async()=>({
    ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({reply:'上衣搭配西裤。',pieces})}}]})
  }));
  assert.deepEqual(itemIds,['a','b']);
  const media=require('../miniprogram/packages/wardrobe/pages/manager/studio-media');
  const [card]=media.chatCards([{id:'reply',itemIds:[...itemIds,'removed']}],items,{looks:[],calendar:[]});
  assert.deepEqual(card.layers.map(layer=>layer.itemId),itemIds);
  assert.equal(card.missing,1);
});
const calendars = require('../miniprogram/packages/wardrobe/pages/manager/outfit-actions');
test('calendar labels distinguish solar terms, lunar month starts and leap months offline', () => {
  const labels = require('../miniprogram/packages/wardrobe/utils/calendar-labels');
  const year = labels(2026);
  assert.equal(year(10,23).solarTerm,'霜降');
  assert.equal(year(11,7).solarTerm,'立冬');
  assert.equal(year(11,22).solarTerm,'小雪');
  assert.equal(year(11,9).lunarLabel,'十月');
  assert.deepEqual(year(11,29),{lunarLabel:'廿一',solarTerm:''});
  assert.equal(labels(2025)(7,25).lunarLabel,'闰六月');
  assert.ok(labels(1900)(1,1).lunarLabel);
  assert.ok(labels(2100)(12,31).lunarLabel);
});
const event = dataset => ({currentTarget:{dataset}});

function pageWith(methods, data) {
  return {...methods, data, setData(patch) {Object.assign(this.data,patch);}, toast(text) {this.notice=text;}};
}

test('future plans do not count as wear and zero is a known purchase price', () => {
  const items=model.catalog({
    items:[{id:'a',wornDates:['2026-10-10'],price:'0'}, {id:'b',price:'',createdAt:new Date(2026,3,1).getTime()}],
    looks:[{id:'look',layers:[{itemId:'a'}]}],calendar:[{date:'2026-10-10',lookId:'look'},{date:'2027-10-10',lookId:'look'}]
  },'2026-11-29');
  assert.deepEqual(items.map(i=>i.wearCount),[1,0]);
  assert.equal(items[0].costPerWear,'¥0.00');
  const stats=model.statistics(items,'2026-11-29');
  assert.equal(stats.average,'¥0');assert.equal(stats.wears,1);assert.deepEqual(stats.idle.map(i=>i.id),['b']);
});

test('category children with the same name remain independent when toggling a whole family', () => {
  const items=[{id:1,family:'上装',subcategory:'其他'},{id:2,family:'下装',subcategory:'其他'}];
  const p=pageWith(studio,{studioItems:items,filterDraft:{category:['上装 / 其他']},studioFamilies:['上装','下装']});
  p.editFilter(event({key:'category'}));
  assert.equal(p.data.choiceFamily,'上装');
  p.filterFamily(event({name:'下装'}));p.toggleChoice(event({name:'下装'}));
  p.toggleChoice(event({name:'下装 / 其他'}));p.commitChoice();
  assert.deepEqual(model.filter(items,p.data.filterDraft).map(i=>i.id),[1]);
  p.resetFilterDraft();assert.equal(p.data.studioSheet,'filters');assert.deepEqual(p.data.filterDraft,{sort:'最近添加'});
});

test('material selections cap at five and a reversed temperature interval is rejected', () => {
  const p=pageWith(studio,{attributeKey:'fabric',attributeValue:'棉 · 麻 · 丝绸/丝光棉 · 牛仔 · 毛线/针织',attributeSearch:'',studioItems:[],tempLow:15,tempHigh:15});
  p.attributeChoice(event({name:'羊绒'}));assert.equal(p.notice,'最多选择 5 项');
  p.attributeChoice(event({name:'自定义材质'}));assert.ok(!p.data.attributeValue.includes('自定义材质'));
  p.temperatureStep(event({field:'tempLow',delta:1}));assert.equal(p.data.tempLow,15);
});

test('calendar shows scheduled outfits and individual garments on leap day', () => {
  const p=pageWith(calendars,{year:2028,selectedDate:'2028-02-29',state:{
    items:[{id:'a',image:'coat',wornDates:['2028-02-29']}],looks:[{id:'l',name:'一套',layers:[]}],calendar:[{date:'2028-02-29',lookId:'l'}]}});
  p.renderCalendarYear();assert.equal(p.data.calendarMonths.length,12);
  const feb=p.data.calendarMonths[1];assert.equal(feb.dates.at(-1).day,29);assert.equal(feb.marked,1);
  assert.equal(p.data.dayWorn[0].id,'a');assert.equal(p.data.dayLooks[0].id,'l');
});

test('fitting accepts at most six pieces while the collage retains its own limit', () => {
  const ids=['a','b','c','d','e','f'];
  const p=pageWith(studio,{pickedIds:ids,pickerMode:'fitting'});p.refreshPicker=()=>{};
  p.pickPiece(event({id:'g'}));assert.equal(p.data.pickedIds.length,6);
  p.pickPiece(event({id:'b'}));p.pickPiece(event({id:'g'}));assert.deepEqual(p.data.pickedIds,['a','c','d','e','f','g']);
});

test('cutout selection saves only checked garments and a reopened job retains completion', async t => {
  const api=require('../miniprogram/shared/account-api');
  const photo=require('../miniprogram/packages/wardrobe/utils/closet-photo');
  const store=require('../miniprogram/shared/closet-store');
  t.mock.method(api,'cachedUser',()=> 'test-owner');
  t.mock.method(photo,'dataUrl',async()=> 'test-image');
  t.mock.method(photo,'save',async image=>'saved:'+image);
  t.mock.method(require('../miniprogram/packages/wardrobe/utils/closet-cutout'),'temporaryImage',async image=>image+'.jpg');
  let jobs=0;
  t.mock.method(api,'call',async(path,method,data)=>{
    if(path==='/wardrobe/product-photos'){
      assert.equal(data.image,'test-image');
      assert.equal(data.item.label,jobs===0?'衬衫':'外套');
      return {id:String(++jobs)};
    }
    if(path==='/wardrobe/product-photos/1')return {status:'done',image:'generated'};
    if(path==='/wardrobe/product-photos/2')return {status:'failed',error:'出图失败'};
    if(path==='/wardrobe/product-photos/3')return {status:'done',image:'regenerated'};
    return {items:[
    {label:'衬衫',category:'上装',subcategory:'衬衫',garmentBox:[120,200,850,530],seasons:['夏季'],pattern:'条纹',sleeve:'长袖',occasion:'通勤'},
    {label:'外套',category:'外套',subcategory:'开衫',seasons:['秋季']}
    ]};
  });
  const saved=t.mock.method(store,'addItems',()=>{});
  const p=pageWith(studio,{screen:'extract',extractSource:'photo',categories:[]});
  p.extraction={owner:'test-owner'};p.refresh=()=>{};p.go=()=>{};
  await p.startExtraction();assert.equal(p.data.extractPhase,'choose');assert.equal(p.data.extractSelected,1);
  assert.equal(p.data.extractRows[1].original,true);
  p.toggleAllExtract();p.toggleAllExtract();assert.equal(p.data.extractRows[1].on,false);
  await p.retryExtractImage(event({id:p.data.extractRows[1].id}));
  assert.equal(jobs,3);
  assert.equal(p.data.extractSelected,2);
  assert.equal(p.data.extractRows[1].image,'regenerated.jpg');
  p.toggleExtract(event({id:p.data.extractRows[1].id}));
  await p.keepExtracted();await p.keepExtracted();assert.equal(saved.mock.callCount(),1);
  const [shirt]=saved.mock.calls[0].arguments[0];assert.equal(shirt.image,'saved:generated.jpg');assert.equal(shirt.name,'衬衫');assert.equal(shirt.pattern,'条纹');assert.equal(shirt.sleeve,'长袖');assert.equal(shirt.occasion,'通勤');assert.equal(p.data.extractPhase,'done');
  p.data.extractDetached=true;p.openExtraction();assert.equal(p.data.extractPhase,'done');
});

test('a concurrent fitting thumbnail read shares one request, and switching owners refetches', async t => {
  const api=require('../miniprogram/shared/account-api');
  const previews=require('../miniprogram/shared/try-on-preview');
  let owner='preview-user-a';t.mock.method(api,'cachedUser',()=>owner);
  const request=t.mock.method(api,'call',async()=>({image:'image-of-'+owner}));
  const pair=await Promise.all([previews.load('same'),previews.load('same')]);
  assert.deepEqual(pair,['image-of-preview-user-a','image-of-preview-user-a']);assert.equal(request.mock.callCount(),1);
  owner='preview-user-b';assert.equal(await previews.load('same'),'image-of-preview-user-b');assert.equal(request.mock.callCount(),2);
});

test('failed album reads can be retried without replacing the previous selection', async t => {
  const previous=global.wx;t.after(()=>{global.wx=previous;});
  global.wx={chooseMedia({fail}) {fail({errMsg:'chooseMedia:fail cancel'});}};
  const p=pageWith(studio,{screen:'extract',extractSource:'first.jpg',extractRows:[{id:'a',on:true}],extractPhase:'choose'});
  p.extraction={};await p.extractPhoto();
  assert.equal(p.data.extractSource,'first.jpg');assert.equal(p.data.extractRows.length,1);assert.equal(p.data.extractPhase,'choose');
});

test('filter chips report compact labels, whole-family coverage, and retain the parent draft on cancel', () => {
  const p=pageWith(studio,{studioItems:[],filterDraft:{category:['上装']},screen:''});
  p.editFilter(event({key:'category'}));
  assert.equal(p.data.choiceChildren[0].on,true);assert.equal(p.data.choiceChildren[1].covered,true);
  p.toggleChoice(event({name:'上装 / T恤'}));p.cancelChoice();
  assert.deepEqual(p.data.filterDraft.category,['上装']);
  assert.equal(p.filterSummary('category',['鞋','上装 / 衬衫','上装 / T恤','包']),'鞋 · 衬衫 · T恤 +1');
  p.toggleFilterFlag(event({key:'star'}));assert.equal(p.data.filterDraft.star,true);
  p.editFilter(event({key:'season'}));assert.deepEqual(p.data.choiceOptions.map(o=>o.short),['春','夏','秋','冬']);
});


test('picker filters do not discard selected garments or change the closet filter', () => {
  const closetFilter={color:['红色']};
  const p=pageWith(studio,{screen:'picker',pickedIds:['a'],pickerFilters:{sort:'最近添加'},
    garmentFilters:closetFilter,studioItems:[{id:'a',family:'上装',color:'红色'},{id:'b',family:'下装',color:'蓝色'}]});
  p.studioOverlay(event({sheet:'filters'}));
  p.editFilter(event({key:'color'}));
  p.toggleChoice(event({name:'蓝色'}));
  p.commitChoice(); p.applyStudioFilters();
  assert.deepEqual(p.data.pickerItems.map(i=>i.id),['b']);
  assert.deepEqual(p.data.pickedItems.map(i=>i.id),['a']);
  assert.equal(p.data.pickerFilterCount,1);
  p.clearStudioFilters();
  assert.equal(p.data.pickerItems.find(i=>i.id==='a').on,true);
  p.clearPicked();
  assert.deepEqual(p.data.pickedItems,[]);
  assert.deepEqual(p.data.garmentFilters,closetFilter);
});

test('the photo extraction selection can select all and cancel all without altering candidate details', () => {
  const p=pageWith(studio,{extractPhase:'choose',extractRows:[{id:'a',on:true},{id:'b',on:false}],extractSelected:1});
  p.toggleAllExtract(); assert.equal(p.data.extractSelected,2);
  p.toggleAllExtract(); assert.equal(p.data.extractSelected,0);
  p.toggleExtract(event({id:'b'})); assert.deepEqual(p.data.extractRows,[{id:'a',on:false},{id:'b',on:true}]);
  p.data.extractPhase='saving';p.toggleAllExtract();assert.equal(p.data.extractSelected,1);
});

test('purchase date wheel clamps the day for leap years and commits the displayed date', () => {
  const p=pageWith(studio,{screen:'upload',draft:{purchaseDate:'2024-01-31'}});
  p.refreshUpload=()=>{};
  p.editAttribute(event({key:'purchaseDate'}));
  const year=p.data.dateYears.indexOf(2024);
  p.changeDateParts({detail:{value:[year,1,30]}});
  assert.equal(p.data.dateDays.length,29);assert.deepEqual(p.data.dateIndices,[year,1,28]);
  p.changeDateParts({detail:{value:[year+1,1,28]}});p.finishDate();
  assert.equal(p.data.draft.purchaseDate,'2025-02-28');
});

test('legacy all-season garments display the full badge and open with all four checkmarks', () => {
  const [item]=model.catalog({items:[{season:'四季'}],looks:[],calendar:[]});
  assert.equal(item.seasonLabel,'四季');
  const p=pageWith(studio,{detail:item});
  p.editAttribute(event({key:'season'}));
  assert.equal(p.data.attributeCount,4);
  assert.ok(p.data.attributeOptions.every(o=>o.on));
});

test('a tag can be added, removed and saved with the last typed entry', () => {
  const p=pageWith(studio,{screen:'upload',draft:{tags:['通勤']}});
  p.refreshUpload=()=>{};p.editAttribute(event({key:'tags'}));
  p.searchAttribute({detail:{value:'常穿'}});p.addAttributeOption();
  p.attributeChoice(event({name:'通勤'}));
  p.searchAttribute({detail:{value:'约会'}});p.saveAttribute();
  assert.deepEqual(p.data.draft.tags,['常穿','约会']);
});

test('failed extraction can be repaired with an album photo while retaining recognized details', async t => {
  const previous=global.wx;
  t.after(()=>{global.wx=previous;});
  let choose;
  global.wx={chooseMedia(options){choose=options;}};
  const row={id:'a',category:'上装',image:'source.jpg',original:true,on:false,renderError:'单品展示图生成失败'};
  const p=pageWith(studio,{screen:'extract',extractPhase:'choose',extractRows:[row],extractSelected:0});
  p.extraction={};
  let pending=p.toggleExtract(event({id:'a'}));
  choose.fail({errMsg:'chooseMedia:fail cancel'});await pending;
  assert.equal(p.data.extractRows[0],row);
  pending=p.toggleExtract(event({id:'a'}));
  choose.success({tempFiles:[{tempFilePath:'replacement.jpg'}]});await pending;
  assert.deepEqual(p.data.extractRows[0],{...row,image:'replacement.jpg',original:false,on:true,renderError:''});
  assert.equal(p.data.extractSelected,1);
});

test('changing the scheduling month clears an off-screen selection and aligns leap day to Tuesday', () => {
  const p=pageWith(calendars,{scheduleDate:'2028-01-31'});
  p.jumpScheduleMonth({detail:{value:'2028-02'}});
  assert.equal(p.data.scheduleDate,'');
  p.confirmSchedule();
  assert.equal(p.notice,'请选择穿搭日期');
  assert.equal(p.data.scheduleDays.findIndex(d=>d.day===29)%7,1);
  p.pickScheduleDate(event({date:'2028-02-29'}));
  p.showScheduleMonth(2028,2);
  assert.equal(p.data.scheduleDate,'2028-02-29');
});

test('picker asks for the selected scene even when the optional description is empty', async t => {
  const actions=require('../miniprogram/packages/wardrobe/pages/manager/studio-actions');
  const api=require('../miniprogram/shared/account-api');
  const requests=[];
  t.mock.method(api,'cachedUser',()=> 'owner');
  t.mock.method(api,'call',async (path,method,body)=>{
    requests.push(body);
    return {reply:'适合约会。',itemIds:['coat']};
  });
  const page={data:{screen:'picker',assistScene:'约会',assistNote:'',assistIds:[],pickedIds:[],
    studioItems:[{id:'coat'}],state:{profile:{}}},setData(patch){Object.assign(this.data,patch);},refreshPicker(){}};
  await actions.assistPick.call(page);
  page.data.assistNote='要走很多路';
  await actions.assistPick.call(page);
  assert.equal(requests.length,2);
  for(const request of requests){
    assert.equal(request.scene,'约会');
    assert.match(request.question,/约会/);
  }
  assert.match(requests[1].question,/要走很多路/);
});

test('picker carries scene and personal context, and keeps manually selected IDs on reroll', async () => {
  const context={weather:{city:'东莞',min:15,max:21},analysis:{colors:['蓝色']}};
  const input={question:'走路多',scene:'通勤',preference:'喜欢简约',lockedIds:['coat','deleted'],previousIds:['skirt'],
    items:['coat','skirt','pants'].map(id=>({id,name:id}))};
  const result=await suggest(input,{apiKey:'test',baseUrl:'https://example.invalid',timeout:500},async (_,request)=>{
    const payload=JSON.parse(JSON.parse(request.body).messages.at(-1).content);
    assert.deepEqual(payload.picker,{scene:'通勤',locked:['coat'],previous:['skirt'],...context});
    assert.equal(payload.preference,input.preference);
    const content=JSON.stringify({reply:'保留外套，搭配长裤。',pieces:[{id:'pants'},{id:'invented',name:'skirt'}]});
    return {ok:true,json:async()=>({choices:[{message:{content}}]})};
  },context);
  assert.deepEqual(result.itemIds,['coat','pants']);
});

test('an explicit single top replaces a full outfit even with locked items and an overlong model result', async () => {
  const items=[
    {id:'pants',name:'长裤',category:'下装'}, {id:'shirt',name:'白衬衫',category:'上装'},
    {id:'tee',name:'蓝T恤',category:'上装'}, {id:'shoe',name:'平底鞋',category:'鞋'}
  ];
  const config={apiKey:'test',baseUrl:'https://example.invalid',timeout:500};
  for(const field of ['requirements','adjustment']){
    const body={question:'只选一件上衣',[field]:'只选一件上衣',items,lockedIds:['pants'],previousIds:['shoe','tee']};
    const result=await suggest(body,config,async (_,request)=>{
      const input=JSON.parse(JSON.parse(request.body).messages.at(-1).content);
      assert.deepEqual(input.wardrobe.map(i=>i.id),['shirt','tee']);
      const content=JSON.stringify({itemIds:['pants','shirt','tee','shoe'],reply:'配长裤和平底鞋。'});
      return {ok:true,json:async()=>({choices:[{message:{content}}]})};
    },{});
    assert.deepEqual(result.itemIds,['shirt']);
    assert.doesNotMatch(result.reply,/长裤|平底鞋/);
    const empty=await suggest({...body,items:[items[0]]},config,()=>assert.fail('no eligible candidates'),{});
    assert.equal(empty.noMatch,true);
    assert.deepEqual(empty.itemIds,[]);
  }
});
