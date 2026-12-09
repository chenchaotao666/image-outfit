const {normalizeFabrics} = require('../../../../shared/garment-fabrics');
const {fittingScenes} = require('../../../../shared/outfit-scenes');
const model = require('./studio-model');
const store = require('../../utils/closet-store');
const api = require('../../../../shared/account-api');
const photo = require('../../utils/closet-photo');
const cutouts = require('../../utils/closet-cutout');
const {recognitionCategories} = require('../../utils/garment-catalog');
const {pairShoes, recognitionPatch} = require('../../utils/recognition-items');
const eventData = e => e.currentTarget.dataset;
const filterKeys = ['color','category','season','brand','fabric','name','sort'];
const glyphs=require('../../../../shared/garment-glyphs');
const icons = {上装:'top',下装:'pants',裙装:'dress',外套:'coat',鞋:'shoe',包:'bag',配饰:'ring',内衣及更多:'inner'};
const filterLabels = {category:'类别',color:'颜色'};
const seasonMarks = {春季:'#709365',夏季:'#b78935',秋季:'#99693b',冬季:'#556b8e'};
const defaults = {sort:'最近添加'};
const multipleAttributes = ['season','fabric','style','occasion','tags'];
function extractSelection(rows) {
  const selected = rows.filter(row => row.on).length;
  return {extractRows:rows, extractSelected:selected, extractAll:selected > 0 && rows.every(row => row.original || row.on)};
}
async function renderExtractedItem(page, token, task, current) {
  if (!task.jobId) {
    const job = await api.call('/wardrobe/product-photos','POST',{
      image:token.sourceImage,item:task.candidate,requestId:task.requestId
    },token.owner);
    task.jobId = job.id;
  }
  while (current()) {
    let job;
    try {
      job = await api.call('/wardrobe/product-photos/'+task.jobId,'GET',undefined,token.owner);
    } catch (error) {
      if (error.status===404) {task.jobId=null;task.requestId=store.uid();}
      throw error;
    }
    if (!current()) return;
    if (job.status==='done') {
      // Concurrent renders share one canvas. Finish exporting each frame before drawing the next.
      const preview=(page.extractionPreview || Promise.resolve()).then(()=>{
        if (current()) return cutouts.temporaryImage(job.image,page,'#extraction-canvas','jpg');
      });
      page.extractionPreview=preview.then(()=>{},()=>{});
      return preview;
    }
    if (job.status==='failed') {
      task.jobId=null;
      task.requestId=store.uid();
      throw Error(job.error || '展示图生成失败');
    }
    if (job.status!=='running') throw Error('展示图任务状态异常');
    await new Promise(resolve=>setTimeout(resolve,1800));
  }
}
function filterCount(values = {}) {
  return Object.entries(values).filter(([key,value]) => key==='sort' ? value && value!==defaults.sort : value===true || Boolean(value?.length)).length;
}
function dateWheel(value) {
  const match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(value || model.dateKey());
  const date=match ? new Date(Number(match[1]),Number(match[2])-1,Number(match[3])) : new Date();
  const year=date.getFullYear(), month=date.getMonth(), start=Math.min(1900,year);
  return {dateYears:Array.from({length:Math.max(2100,year)-start+1},(_,i)=>start+i),
    dateMonths:Array.from({length:12},(_,i)=>i+1),dateDays:monthDays(year,month),dateIndices:[year-start,month,date.getDate()-1]};
}
function monthDays(year,month){return Array.from({length:new Date(year,month+1,0).getDate()},(_,i)=>i+1);}
function attributeValues(value) {
  return [...new Set([].concat(value || []).flatMap(v=>String(v).split(/[、,，·]/)).map(v=>v.trim()).filter(Boolean))];
}
const guide = ['按品类浏览衣物，点「查看全部」展开这一类。','用搜索框按名称、颜色或风格找衣服。','通过筛选组合颜色、材质和季节。','点右下角加号，拍照或从相册导入衣物。','打开单品可以修改基本信息、记录穿着或加入搭配。'];
const detailGuide = ['点击主图右上角的爱心即可收藏这件衣物。','在「整理图片」里旋转或更换这件衣物的封面照。','点「AI 补全」可从照片中补充缺失的基本信息、风格和场景。','轻点属性行即可编辑，保存后返回详情。','点「今天穿了」记录穿着，同一件衣物每天只计一次。'];
const guideTitles=['收藏衣物','整理图片与换封面','AI 一键补全信息','详情即编辑','今日穿搭打卡'];
const guideTargets=['.photo-heart','.photo-edit','.detail-tools','.detail-fields','.wear-action'];
function pickImage(source, count=1) {
  return new Promise((resolve,reject)=>wx.chooseMedia({mediaType:['image'],sourceType:[source],count,success:r=>resolve(r.tempFiles.map(f=>f.tempFilePath)),fail:reject}));
}
function detailCategories(page) {
  return recognitionCategories(page.data.categories);
}
function detailChildren(page, family, selected) {
  const children = detailCategories(page).find(row => row.name === family)?.children || [];
  const existing = (page.data.studioItems || []).filter(item=>item.family===family).map(item=>item.subcategory);
  return [...new Set([...children,...existing,selected].filter(Boolean))].map(name=>({name,glyph:glyphs[family+'/'+name] || null}));
}
function optionsFor(page,key) {
  if (key==='fabric') return model.choices.fabric;
  const items=page.data.studioItems || [];
  if (key==='category') return [...new Set([...detailCategories(page).map(row=>row.name),...items.map(i=>i.family).filter(Boolean)])];
  return [...new Set([...(model.choices[key] || []),...items.flatMap(i=>multipleAttributes.includes(key)?attributeValues(i[key]):[].concat(i[key] || []))])].filter(Boolean);
}
function picked(options, selected) {return options.map(name=>({name,on:selected.includes(name),tone:model.colors[name] || seasonMarks[name] || '',short:seasonMarks[name]?name[0]:name,swatch:model.fabrics[name]?.[0] || '',group:model.fabrics[name]?.[1] || '',icon:icons[name] || ''}));}
module.exports = {
  studioView(state) {
    const studioItems=model.catalog(state);
    const filter=this.data.garmentFilters || defaults;
    const filtered=model.filter(studioItems,filter,this.data.query || '');
    const activeFilters=filterCount(filter);
    const families=[...new Set([...Object.keys(model.groups),...studioItems.map(i=>i.family)])];
    const groups=families.map(name=>({name,icon:icons[name] || 'top',items:filtered.filter(i=>i.family===name)})).filter(g=>g.items.length);
    const family=this.data.family || '', child=this.data.child || '';
    const familyItems=filtered.filter(i=>!family || i.family===family);
    const counts=new Map();
    for(const item of studioItems) {
      if(!item.color) continue;
      const name=item.colorShade?.family===item.color && item.colorShade.name || item.color;
      const swatch=counts.get(name) || {name,count:0,tone:model.colors[item.color] || '#a99881'};
      swatch.count++;
      counts.set(name,swatch);
    }
    const palette=[...counts.values()].sort((a,b)=>b.count-a.count);
    const mainColors=palette.slice(0,2);
    const mainCount=mainColors.reduce((sum,color)=>sum+color.count,0);
    const ranks=families.map(name=>({name,icon:icons[name] || 'top',count:studioItems.filter(item=>item.family===name).length})).filter(group=>group.count);
    const largestGroup=Math.max(1,...ranks.map(group=>group.count));
    const personPhoto=require('../../../../shared/person-photo').savedPhoto(api.cachedUser());
    const history=[...(state.fittings || [])];
    for(const look of state.looks) if(look.tryOnId && !history.some(r=>r.id===look.tryOnId)) history.push({id:look.tryOnId,title:look.name,occasion:look.occasion,layers:look.layers,portraitBoard:look.portraitBoard,background:look.background,createdAt:look.createdAt,lookId:look.id});
    const detail=studioItems.find(i=>i.id===this.data.detail?.id);
    const records=history.filter(r=>!(state.hiddenFittings || []).includes(r.id)).sort((a,b)=>b.createdAt-a.createdAt);
    return {recentFittings:records.slice(0,3),wardrobeStats:model.statistics(studioItems),personPhoto,studioItems,studioGroups:groups,studioFamilies:families, familyChips:picked(families,[]),activeFamilyIcon:icons[family] || '', familyItems:familyItems.filter(i=>!child || i.subcategory===child),
      familyChildren:family ? [...new Set([...(recognitionCategories(state.categories).find(c=>c.name===family)?.children || []),...studioItems.filter(i=>i.family===family).map(i=>i.subcategory).filter(Boolean)])].map(name=>({name,glyph:glyphs[family+'/'+name] || null})) : [],
      filteredTotal:filtered.length, filterCount:activeFilters, filterActive:activeFilters>0,
      studioColors:palette.map(swatch=>({...swatch,size:44+Math.round(44*swatch.count/palette[0].count)})),
      studioColorSummary:mainCount ? '主色调 '+mainColors.map(color=>color.name).join('、')+'（占 '+Math.round(100*mainCount/studioItems.length)+'%）' : '',
      studioUsage:studioItems.filter(i=>i.wearCount).sort((a,b)=>b.wearCount-a.wearCount).slice(0,5),
      studioRanks:ranks.map(group=>({...group,percent:Math.round(group.count/studioItems.length*100),barWidth:100*group.count/largestGroup})),
      starredCount:history.filter(r=>r.starred && !(state.hiddenFittings || []).includes(r.id)).length,
      fittingHistory:records,
      ...(detail ? {detail,detailSections:model.describe(detail)} : {})};
  },
  tapGridItem(e){if(this.data.screen==='family')this.studioItem(e);else this.pickPiece(e);},
  openFamily(e) {const family=eventData(e).name; this.setData({family,child:''}); this.go('family',family);this.refresh();},
  chooseChild(e) {this.setData({child:eventData(e).name || ''});this.refresh();},
  studioItem(e) {
    const detail=this.data.studioItems.find(i=>i.id===eventData(e).id);
    if(!detail)return;
    this.setData({detail,detailSections:model.describe(detail),studioSheet:''});this.go('item','衣物详情');
  },
  studioMenuAction(e){
    const action=eventData(e).action;this.closeStudio();
    if(action==='fitLook')return this.studioRemake({currentTarget:{dataset:{mode:'fitting'}}});
    if(['wearLook','studioRemake','shareStudio','scheduleLook','deleteLook','historyFlag','removeRecord','saveResult','shareResult','saveRecordLook'].includes(action))this[action](e);
  },
  studioOverlay(e) {
    const sheet=eventData(e).sheet;
    this.setData({studioSheet:sheet,lookMenuActions:[{action:'wearLook',label:'今天穿这套',icon:'wear'},{action:'fitLook',label:'AI 试穿这套',icon:'try'},{action:'studioRemake',label:'编辑搭配',icon:'edit'},{action:'shareStudio',label:'分享海报',icon:'share'},{action:'scheduleLook',label:'穿搭日历',icon:'wear'},{action:'deleteLook',label:'删除搭配',icon:'trash'}],guideIndex:0,guideText:(this.data.screen==='item'?detailGuide:guide)[0]});
    if(sheet==='guide')this.showGuideStep(0);
    if(sheet==='sessions')this.searchSessions({detail:{value:''}});
    if(sheet==='filters') this.filterForm(this.data.screen==='picker'?this.data.pickerFilters:this.data.garmentFilters);
  },
  dismissStudio(){if(this.data.studioSheet==='catalogChannels' && this.data.screen==='productLibrary' && this.data.catReturnPreview){this.setData({studioSheet:'catalogPreview'});return;}if(this.data.studioSheet==='filterChoice')return this.cancelChoice();this.closeStudio();},
  closeStudio(){this.setData({studioSheet:''});},
  showGuideStep(i){
    const item=this.data.screen==='item';
    this.setData({guideIndex:i,guideTitle:item?guideTitles[i]:'衣橱使用指南',guideText:(item?detailGuide:guide)[i],guideTarget:item?guideTargets[i]:''});
    if(item && i!==4)wx.pageScrollTo({selector:guideTargets[i],offsetTop:-150,duration:180});
  },
  previousGuide(){if(this.data.guideIndex>0)this.showGuideStep(this.data.guideIndex-1);},
  nextGuide(){const i=this.data.guideIndex+1;if(i===5)return this.closeStudio();this.showGuideStep(i);},
  filterForm(draft){
    draft={...defaults,...draft};
    this.setData({filterDraft:draft,filterDraftCount:filterCount(draft),studioSheet:'filters',filterRows:filterKeys.filter(k=>k!=='category'||this.data.screen!=='family').map(key=>({
      key,label:filterLabels[key] || model.labels[key],value:this.filterSummary(key,draft[key])
    }))});
  },
  filterSummary(key,value){
    const labels=[].concat(value || []).map(v=>key==='category'?v.split(' / ').pop():key==='season'?(v==='四季'?v:v.replace('季','')):v);
    return labels.slice(0,3).join(' · ')+(labels.length>3?' +'+(labels.length-3):'');
  },
  openFilterRow(e){if(eventData(e).key!=='name')this.editFilter(e);},
  editFilter(e){
    const key=eventData(e).key, values=[].concat(this.data.filterDraft[key] || (key==='sort'?defaults.sort:[]));
    this.setData({studioSheet:'filterChoice',choiceKey:key,choiceTitle:filterLabels[key] || model.labels[key],choiceValues:values,choiceOptions:picked(optionsFor(this,key).filter(n=>key!=='season'||n!=='四季'),values),choiceFamily:'',choiceChildren:[],choiceSearch:''});
    if(key==='category')this.filterFamily({currentTarget:{dataset:{name:values[0]?.split(' / ')[0] || '上装'}}});
  },
  filterFamily(e){
    const family=eventData(e).name, selected=this.data.choiceValues;
    if (family!==this.data.choiceFamily) {
      this.setData({choiceAnchor:''});
      const anchor=()=>{if(this.data.choiceFamily===family)this.setData({choiceAnchor:'choice-start'});};
      if(typeof wx!=='undefined' && wx.nextTick) wx.nextTick(anchor);
    }
    const children=detailChildren(this,family).map(c=>c.name);
    this.setData({choiceOptions:this.data.choiceOptions.map(option=>({...option,selectedCount:selected.includes(option.name)?'全部':selected.filter(v=>v.startsWith(option.name+' / ')).length || ''})),choiceFamily:family,choiceFamilyIcon:icons[family],choiceChildren:[{name:'全部'+family,icon:icons[family],value:family,on:selected.includes(family)},...children.map(name=>({
      name,covered:selected.includes(family),glyph:glyphs[family+'/'+name] || null,value:family+' / '+name,on:selected.includes(family)||selected.includes(family+' / '+name)
    }))]});
  },
  searchChoice(e){const q=e.detail.value;this.setData({choiceSearch:q,choiceOptions:picked(optionsFor(this,this.data.choiceKey).filter(s=>s.includes(q)),this.data.choiceValues)});},
  toggleChoice(e){
    const name=eventData(e).name, key=this.data.choiceKey, family=this.data.choiceFamily;
    let before=this.data.choiceValues;
    if(key==='sort'){this.filterForm({...this.data.filterDraft,sort:name});return;}
    if(key==='category'){
      if(name===family)before=before.filter(v=>!v.startsWith(family+' / '));
      else if(before.includes(family))before=before.filter(v=>v!==family).concat(this.data.choiceChildren.slice(1).map(c=>c.value));
    }
    const values=before.includes(name)?before.filter(v=>v!==name):before.concat(name);
    this.setData({choiceValues:values,choiceOptions:picked(this.data.choiceOptions.map(o=>o.name),values)});
    if(key==='category')this.filterFamily({currentTarget:{dataset:{name:family}}});
  },
  typeFilterName(e){this.filterForm({...this.data.filterDraft,name:e.detail.value});},
  resetFilterDraft(){this.filterForm({...defaults});},
  clearChoice(){this.setData({choiceValues:[],choiceOptions:picked(this.data.choiceOptions.map(o=>o.name),[])});if(this.data.choiceKey==='category')this.filterFamily({currentTarget:{dataset:{name:this.data.choiceFamily}}});},
  commitChoice(){this.filterForm({...this.data.filterDraft,[this.data.choiceKey]:this.data.choiceKey==='sort'?this.data.choiceValues[0]:this.data.choiceValues});},
  cancelChoice(){this.filterForm(this.data.filterDraft);},
  toggleFilterFlag(e){const key=eventData(e).key;this.filterForm({...this.data.filterDraft,[key]:!this.data.filterDraft[key]});},
  filterFlag(e){this.filterForm({...this.data.filterDraft,[eventData(e).key]:e.detail.value});},
  applyStudioFilters(){
    if(this.data.screen==='picker'){
      this.setData({pickerFilters:this.data.filterDraft,studioSheet:''});this.refreshPicker();
    }else{this.setData({garmentFilters:this.data.filterDraft,studioSheet:''});this.refresh();}
  },
  clearStudioFilters(){
    if(this.data.screen==='picker'){this.setData({pickerFilters:{...defaults}});this.refreshPicker();return;}
    this.setData({garmentFilters:{...defaults},studioSheet:''});this.refresh();
  },
  updateGarment(patch){
    if ('fabric' in patch) patch={...patch,fabric:normalizeFabrics(patch.fabric).join(' · ')};
    const id=this.data.detail.id;
    return this.persist(s=>{const item=s.items.find(i=>i.id===id);if(!item)throw Error('衣物已删除');Object.assign(item,patch);});
  },
  editAttribute(e){
    const key=eventData(e).key, draft=this.data.screen==='upload'?this.data.draft:null, detail=draft?{...draft,family:model.categoryOf(draft)}:this.data.detail;
    const range=String(detail.temperature || '').match(/-?\d+/g);
    const family=detail.family && detail.family!=='未分类' ? detail.family : detailCategories(this)[0]?.name || '上装';
    let values=attributeValues(key==='category'?detail.family:key==='season' && detail.seasons?.length?detail.seasons:detail[key]);
    if(key==='fabric')values=normalizeFabrics(detail.fabric);
    if(key==='season' && values.includes('四季'))values=Object.keys(seasonMarks);
    const options=optionsFor(this,key).filter(n=>key!=='season'||n!=='四季');
    const attributeOptions=picked(options,values);
    const selectedIndex=key==='fabric'?attributeOptions.findIndex(option=>option.on):-1;
    this.setData({studioSheet:'attribute',attributeKey:key,attributeTitle:model.labels[key],attributeValue:multipleAttributes.includes(key)||key==='category'?values.join(' · '):String(detail[key] ?? ''),
      ...(key==='purchaseDate'?dateWheel(detail.purchaseDate):{}),attributeSearch:'',attributeTags:values,seasonPreview:key==='season'?values.map(s=>s[0]).join(''):'',seasonClass:values.length===1?model.seasonClass(values[0][0]):'',attributeCount:values.length,attributeMultiple:multipleAttributes.includes(key),attributeImmediate:Boolean(model.choices[key] && !multipleAttributes.includes(key)),
      tempEnabled:Boolean(range?.length===2),tempLow:Number(range?.[0] ?? 15),tempHigh:Number(range?.[1] ?? 24),
      attributeOptions,fabricAnchor:selectedIndex>=0?'fabric-option-'+selectedIndex:'',attributeFamily:family,attributeFamilyIcon:icons[family] || '',attributeChildren:detailChildren(this,family,detail.subcategory),attributeChild:detail.subcategory || ''});
  },
  attributeChoice(e){
    const value=eventData(e).name, key=this.data.attributeKey;
    if(key==='fabric' && !model.choices.fabric.includes(value))return;
    const previous=attributeValues(this.data.attributeValue);
    const values=multipleAttributes.includes(key)
      ? (previous.includes(value)?previous.filter(v=>v!==value):previous.concat(value)) : [value];
    if(['fabric','occasion','style'].includes(key) && values.length>5)return this.toast('最多选择 5 项');
    this.setData({attributeCount:values.length,attributeTags:values,seasonPreview:key==='season'?values.map(s=>s[0]).join(''):'',seasonClass:values.length===1?model.seasonClass(values[0][0]):'',attributeValue:values.join(' · '),attributeOptions:picked([...new Set([...optionsFor(this,key),...values])].filter(n=>n.includes(this.data.attributeSearch || '') && (key!=='season'||n!=='四季')),values),
      ...(key==='category'?{attributeFamily:value,attributeFamilyIcon:icons[value] || '',attributeChildren:detailChildren(this,value),attributeChild:''}:{})});
    if(model.choices[key] && !multipleAttributes.includes(key))this.saveAttribute();
  },
  typeAttribute(e){
    const value=e.detail.value;
    this.setData({attributeValue:value,attributeOptions:picked(optionsFor(this,this.data.attributeKey),attributeValues(value))});
  },
  attributeChild(e){this.setData({attributeValue:this.data.attributeFamily,attributeChild:eventData(e).name || ''});this.saveAttribute();},
  searchAttribute(e){const value=e.detail.value;this.setData({fabricAnchor:'',attributeSearch:value,attributeOptions:picked([...new Set([...optionsFor(this,this.data.attributeKey),...attributeValues(this.data.attributeValue)])].filter(n=>n.includes(value)),attributeValues(this.data.attributeValue))});},
  addAttributeOption(){const name=this.data.attributeSearch.trim();if(!name)return this.toast('先输入要添加的名称');if(attributeValues(this.data.attributeValue).includes(name))return this.toast('已添加');this.attributeChoice({currentTarget:{dataset:{name}}});this.searchAttribute({detail:{value:''}});},
  clearAttribute(){const key=this.data.attributeKey;this.setData({attributeValue:'',attributeCount:0,attributeTags:[],attributeSearch:'',tempEnabled:false,attributeOptions:picked(optionsFor(this,key),[])});if(!multipleAttributes.includes(key))this.saveAttribute();},
  changeDateParts(e){
    const [y,m,d]=e.detail.value, year=this.data.dateYears[y], days=monthDays(year,m), day=Math.min(d+1,days.length);
    this.setData({dateDays:days,dateIndices:[y,m,day-1],attributeValue:model.dateKey(new Date(year,m,day))});
  },
  finishDate(){
    this.changeDateParts({detail:{value:this.data.dateIndices}});
    this.saveAttribute();
  },
  temperatureToggle(e){this.setData({tempEnabled:e.detail.value});},
  temperatureStep(e){const {field,delta}=eventData(e), next=this.data[field]+Number(delta);
    if(next< -50 || next>65 || (field==='tempLow'?next>this.data.tempHigh:next<this.data.tempLow))return this.toast('请检查温度范围');
    this.setData({[field]:next});},

  saveAttribute(){
    const key=this.data.attributeKey, value=(this.data.attributeValue || '').trim();
    if(['category','name'].includes(key)&&!value)return this.toast('请填写'+model.labels[key]);
    if(key==='price'&&value&&(!Number.isFinite(Number(value))||Number(value)<0))return this.toast('请填写有效价格');
    let patch={[key]:key==='fabric'?normalizeFabrics(value).join(' · '):value};
    if(key==='color')patch.colorShade=null;
    if(key==='category')patch.subcategory=this.data.attributeChild;
    if(key==='season'){
      const selected=attributeValues(value);
      patch.seasons=selected.includes('四季')?['春季','夏季','秋季','冬季']:selected;
      patch.season=selected.includes('四季')?'四季':selected[0] || '';
    }
    if(['fabric','style','occasion'].includes(key) && attributeValues(value).length>5)return this.toast('最多选择 5 项');
    if(key==='temperature')patch.temperature=this.data.tempEnabled?this.data.tempLow+'°C ~ '+this.data.tempHigh+'°C':'';
    if(key==='tags')patch.tags=attributeValues([value,this.data.attributeSearch || '']);
    if(this.data.screen==='upload'){this.setData({draft:{...this.data.draft,...patch}});this.refreshUpload();this.closeStudio();return;}
    if(this.updateGarment(patch))this.closeStudio();
  },
  starGarment(){this.updateGarment({starred:!this.data.detail.starred});},
  wearGarment(){
    const today=model.dateKey();
    const item=model.catalog(this.data.state,today).find(row=>row.id===this.data.detail.id);
    if(!item)return;
    const dates=(item.wornDates || []).filter(day=>day!==today);
    const skipped=(item.skippedLookDates || []).filter(day=>day!==today);
    if(!item.wornToday)dates.push(today);
    else if(item.inTodayLook)skipped.push(today);
    if(this.updateGarment({wornDates:dates,skippedLookDates:skipped})){
      this.toast(item.wornToday?'已取消今天的穿着':'已记录今天的穿着');
    }
  },
  wearLook(){if(this.data.lookWornToday)return this.toast('今天已记录');try{store.schedule(model.dateKey(),this.data.look.id);this.refresh();this.toast('已记入穿搭日历');}catch(error){this.toast(error.message);}},
  clearStudioQuery(){this.setData({query:''});this.refresh();},
  garmentAdvice(){const item=this.data.detail;this.go('stylist','小奇');this.newChat();this.setData({chatInput:'用我的「'+item.name+'」搭配一套日常穿搭'});},

  studioPhoto(e){this.studioUpload=true;const {auto}=eventData(e);this.closeStudio();this.setData({uploadType:'item'});this.recognizeOnPick=auto===true || auto==='true';this.choosePhoto(e);},
  openExtraction(){
    this.closeStudio();this.go('extract','照片提取衣物');
    if(this.data.extractDetached && this.extraction?.owner===api.cachedUser()){this.setData({extractDetached:false});return;}
    this.extraction={owner:api.cachedUser()};
    this.setData({extractRows:[],extractSource:'',extractError:'',extractPhase:'pick',extractSelected:0,extractBusy:false,extractDetached:false});
  },
  async repairProductPhoto(){
    const item=this.data.detail;
    if(this.repairingPhoto)return;
    this.repairingPhoto=true;
    this.closeStudio();
    this.setData({repairingProduct:true});
    try{
      const {userId:owner}=await api.session();
      const current=()=>!this.unloaded && this.data.screen==='item' && this.data.detail.id===item.id && this.data.detail.image===item.image && api.cachedUser()===owner;
      if(!current())return;
      const sourceImage=await photo.dataUrl(item.image);
      if(!current())return;
      const task={requestId:store.uid(),candidate:{label:item.name || item.subcategory || item.category,category:item.category,subcategory:item.subcategory,color:item.color}};
      const file=await renderExtractedItem(this,{sourceImage,owner},task,current);
      if(!current())return;
      const image=await photo.save(file);
      if(!current())return;
      this.updateGarment({image,pictures:[...new Set([item.image,...(this.data.detail.pictures || [])])]});
      this.toast('单品展示图已更新');
    }catch(error){if(!this.unloaded && this.data.detail?.id===item.id)this.toast(error.message || '修正失败，请重试');}
    finally{this.repairingPhoto=false;if(!this.unloaded)this.setData({repairingProduct:false});}
  },
  leaveExtractionRunning(){
    if(!this.data.extractBusy && this.data.extractPhase!=='choose')return;
    this.setData({extractDetached:true});this.back();
  },
  showExtractionExample(){
    wx.showModal({title:'照片提取示例',content:'选一张全身穿搭照，点「开始提取」。例如，示例照中的针织开衫和半身裙会分别显示为单品。勾选想留下的衣物，确认后一起加入衣橱。',showCancel:false,confirmText:'知道了'});
  },
  async extractPhoto(){
    if(this.data.extractBusy || this.choosingSource)return;
    const token=this.extraction;this.choosingSource=true;
    try{
      const [src]=await pickImage('album');
      if(this.extraction===token && this.data.screen==='extract')this.setData({extractSource:src,extractRows:[],extractError:'',extractSelected:0,extractPhase:'pick'});
    }catch(error){if(!/cancel/i.test(error.errMsg || ''))this.toast('读取照片失败，请重试');}
    finally{this.choosingSource=false;}
  },
  async startExtraction(){
    const src=this.data.extractSource;if(!src || this.data.extractBusy || this.choosingSource)return;
    const token=this.extraction, current=()=>this.extraction===token && !this.unloaded && token.owner===api.cachedUser() && (this.data.screen==='extract' || this.data.extractDetached);
    this.setData({extractBusy:true,extractPhase:'recognizing',extractError:'',extractProgress:[],extractReady:0});
    try{
      if(!token.owner)token.owner=(await api.session()).userId;
      if(!current())return;
      const image=await photo.dataUrl(src);
      if(!current())return;
      const response=await api.call('/wardrobe/recognize','POST',{image,catalogVersion:2,categories:recognitionCategories(this.data.categories)},token.owner);
      const rows=[], candidates=pairShoes(response.items);
      if(!current())return;
      const progress=candidates.map(candidate=>({id:store.uid(),name:candidate.label || candidate.subcategory || candidate.category || '单品',status:'等待生成',image:''}));
      this.setData({extractProgress:progress});
      const shoeOutlines=candidates.filter(item=>/鞋|靴/.test(item.category || item.label)).flatMap(item=>item.outlines || []);
      token.sourceImage=image;
      token.tasks=new Map();
      await Promise.all(candidates.map(async (candidate,index)=>{
        const {id,name}=progress[index],task={candidate:{
          ...candidate,...(/下装|裙装/.test(candidate.category) && shoeOutlines.length ? {excludeOutlines:shoeOutlines} : {})
        },requestId:id};
        this.setData({['extractProgress['+index+'].status']:'生成中'});
        token.tasks.set(id,task);
        let pic,renderError='';
        try {pic=await renderExtractedItem(this,token,task,current);}
        catch(error){renderError=error.message || '展示图生成失败';}
        if(!current())return;
        this.setData({['extractProgress['+index+'].status']:pic?'已生成':'生成失败',['extractProgress['+index+'].image']:pic || '',extractReady:this.data.extractReady+(pic?1:0)});
        rows[index]={...recognitionPatch({},candidate),id,name,
          image:pic || src,original:!pic,on:!!pic,renderError,recognized:true};
      }));
      if(current())this.setData({...extractSelection(rows),extractPhase:rows.length?'choose':'pick',extractError:rows.length?'':'未识别到衣物，请换一张清晰照片'});
    }catch(error){if(current())this.setData({extractPhase:'pick',extractError:error.message || '提取失败，请重试'});}
    finally{if(current())this.setData({extractBusy:false});}
  },
  async retryExtractImage(e){
    const id=eventData(e).id,token=this.extraction,task=token?.tasks?.get(id);
    if(!task || this.data.extractBusy || this.data.extractPhase!=='choose')return;
    const current=()=>this.extraction===token && !this.unloaded && token.owner===api.cachedUser() && (this.data.screen==='extract' || this.data.extractDetached);
    const progress=this.data.extractRows.map(row=>({id:row.id,name:row.name,image:row.original?'':row.image,status:row.id===id?'重新生成中':row.original?'生成失败':'已生成'}));
    this.setData({extractPhase:'recognizing',extractBusy:true,extractProgress:progress,extractReady:progress.filter(row=>row.image).length});
    try {
      const image=await renderExtractedItem(this,token,task,current);
      if(current())this.setData(extractSelection(this.data.extractRows.map(r=>r.id===id?{...r,image,renderError:'',original:false,on:true}:r)));
    }catch(error){
      if(current())this.setData(extractSelection(this.data.extractRows.map(r=>r.id===id?{...r,renderError:error.message || '展示图生成失败'}:r)));
    }finally{if(current())this.setData({extractBusy:false,extractPhase:'choose'});}
  },
  previewExtract(e){
    const image=eventData(e).src;
    if(image)wx.previewImage({current:image,urls:[...new Set([image,this.data.extractSource].filter(Boolean))]});
  },
  toggleAllExtract(){
    if(this.data.extractPhase!=='choose')return;
    const rows=this.data.extractRows, clear=extractSelection(rows).extractAll;
    if(!clear && rows.every(row=>row.original))return this.toast('请先重试生成或更换单品图片');
    this.setData(extractSelection(rows.map(row=>({...row,on:!clear && !row.original}))));
  },
  toggleExtract(e){
    if(this.data.extractPhase!=='choose')return;
    const id=eventData(e).id, row=this.data.extractRows.find(item=>item.id===id);
    if(!row)return;
    if(row.original)return this.replaceExtractImage(e);
    this.setData(extractSelection(this.data.extractRows.map(item=>item.id===id?{...item,on:!item.on}:item)));
  },
  async replaceExtractImage(e){
    const id=eventData(e).id, token=this.extraction;
    if(this.choosingSource || this.data.extractPhase!=='choose')return;
    this.choosingSource=true;
    try {
      const [image]=await pickImage('album');
      if(image && this.extraction===token && this.data.screen==='extract' && this.data.extractPhase==='choose'){
        this.setData(extractSelection(this.data.extractRows.map(row=>row.id===id?{...row,image,renderError:'',original:false,on:true}:row)));
      }
    }catch(error){if(!/cancel/i.test(error.errMsg || ''))this.toast('读取照片失败，请重试');}
    finally{this.choosingSource=false;}
  },
  async keepExtracted(){
    const rows=this.data.extractRows.filter(i=>i.on);if(!rows.length || this.data.extractBusy || this.choosingSource || this.data.extractPhase!=='choose')return;
    const token=this.extraction,current=()=>this.extraction===token && !this.unloaded && token.owner===api.cachedUser() && (this.data.screen==='extract' || this.data.extractDetached);
    this.setData({extractBusy:true,studioSheet:'',extractPhase:'saving',extractError:'',extractSaved:0});
    try{
      const items=[];
      for(const row of rows){
        if(!current())return;
        const {on,id,original,renderError,...item}=row;
        item.image=await photo.save(item.image,token.owner);
        items.push(item);if(current())this.setData({extractSaved:items.length});
      }
      if(!current())return;
      store.addItems(items);this.refresh();this.setData({extractPhase:'done'});
    }catch(error){if(current())this.setData({extractError:error.message || '保存失败，可重试',extractPhase:'choose'});}
    finally{if(current())this.setData({extractBusy:false});}
  },
  showStudioResult(e){
    if (!this.data.communityEntry?.studio || this.unloaded) return;
    this.setData({communityEntry:null});this.refresh();
    const rec=this.data.fittingHistory.find(r=>r.id===e.detail.id);
    if(rec){if(this.data.screen!=='fittingRecord')this.go('fittingRecord','AI 穿搭结果');this.setData({record:rec});}
  },
  saveRecordLook(){
    const rec=this.data.record;
    const look=this.data.state.looks.find(l=>l.tryOnId===rec.id);
    if(look)return this.openLook({currentTarget:{dataset:{id:look.id}}});
    if(!rec.layers?.length)return this.toast('没有可保存的单品');
    try{store.saveLook({name:rec.title || 'AI 试穿',layers:rec.layers,portraitBoard:!!rec.portraitBoard,background:rec.background || '#ffffff',editor:'bangda',tryOnId:rec.id,tryOnPieceIds:rec.layers.map(p=>p.id),occasion:rec.occasion || '日常'});this.refresh();this.toast('已加入搭配');}
    catch(error){this.toast(error.message);}
  },
  openPicker(e){
    const mode=eventData(e).mode || 'editor';
    const preferred=this.data.state.profile.preferences?.scenes || [];
    const scenes=[...new Set([...preferred,...fittingScenes,'派对','运动','居家'])];
    this.pickRequest=null;
    this.setData({assistScenes:scenes,assistScene:scenes[0],assistNote:'',assistBusy:false,assistAdjustment:'',assistReason:'',assistIds:[],pickerMode:mode,fittingScenes,pickerScene:mode==='fitting'?'日常':'',pickerFamily:'',pickerFilters:{...defaults},pickedIds:[],pickerQuery:''});this.go('picker',mode==='fitting'?'选择穿搭单品':'创建搭配');this.refreshPicker();
  },
  refreshPicker(){
    const {pickerFamily,pickedIds,pickerQuery,pickerFilters}=this.data;
    const items=this.data.studioItems || [];
    const filtered=model.filter(items,pickerFilters || defaults,pickerQuery || '').filter(i=>!pickerFamily || i.family===pickerFamily);
    this.setData({pickerItems:filtered.map(i=>({...i,on:pickedIds.includes(i.id)})),
      pickerFilterCount:filterCount(pickerFilters),pickedItems:pickedIds.map(id=>items.find(i=>i.id===id)).filter(Boolean)});
  },
  chooseAssistScene(e){
    this.pickRequest=null;
    this.setData({assistScene:eventData(e).name,assistBusy:false,assistAdjustment:'',assistReason:''});
  },
  updateAssistNote(e){
    this.pickRequest=null;
    this.setData({assistNote:e.detail.value,assistBusy:false,assistAdjustment:'',assistReason:''});
  },
  editAssistAdjustment(e){
    this.setData({assistAdjustment:e.currentTarget.dataset.note || e.detail.value || ''});
  },
  async assistPick(e){
    const {studioItems=[],pickedIds,assistIds,assistScene,assistNote,state}=this.data;
    if(this.data.assistBusy || !studioItems.length)return;
    const refine=e?.currentTarget?.dataset?.action==='refine';
    const adjustment=refine ? (this.data.assistAdjustment || '').trim() : '';
    if(refine && !adjustment)return;
    const previous=new Set(assistIds);
    const locked=pickedIds.filter(id=>!previous.has(id));
    if(locked.length>=store.MAX_OUTFIT_ITEMS && !assistNote.trim() && !adjustment)return this.toast('已选满，请先移除一件衣物');
    const request={};
    this.pickRequest=request;
    const current=()=>!this.unloaded && this.pickRequest===request && this.data.screen==='picker';
    this.setData({assistBusy:true});
    try{
      const owner=api.cachedUser() || (await api.session()).userId;
      if(!current())return;
      const priority=new Set(pickedIds);
      const candidates=[...studioItems.filter(i=>priority.has(i.id)),...studioItems.filter(i=>!priority.has(i.id))].slice(0,160);
      const items=candidates.map(({id,name,family,subcategory,color,seasonLabel,style,occasion,temperature,thickness})=>({
        id,name,category:family,subcategory,color,season:seasonLabel,style,occasion,temperature,thickness
      }));
      const settings=state.settings || {};
      const response=await api.call('/wardrobe/stylist','POST',{
        mode:'picker',scene:assistScene,refine,
        requirements:assistNote.trim(),adjustment,
        question:[`我选的场景是「${assistScene}」。`,assistNote.trim(),adjustment].filter(Boolean).join('\n'),
        lockedIds:locked,previousIds:assistIds,items,city:settings.city || '东莞',placeId:settings.place?.id,
        preference:JSON.stringify(state.profile.preferences || {})
      },owner);
      if(!current() || owner!==api.cachedUser())return;
      const available=new Set(this.data.studioItems.map(i=>i.id));
      const ids=[...new Set(response.itemIds)].filter(id=>available.has(id)).slice(0,store.MAX_OUTFIT_ITEMS);
      if(!ids.length && !response.noMatch)return this.toast(response.reply || '没有合适的衣物，请调整要求');
      this.setData({pickedIds:ids,assistIds:ids.filter(id=>!locked.includes(id)),assistReason:response.reply,assistAdjustment:'',pickerScene:assistScene});
      this.refreshPicker();
    }catch(error){if(current())this.toast(error.message || '帮选失败，请重试');}
    finally{if(current())this.setData({assistBusy:false});}
  },
  clearPicked(){this.pickRequest=null;this.setData({pickedIds:[],assistIds:[],assistBusy:false,assistAdjustment:'',assistReason:''});this.refreshPicker();},
  pickerSearch(e){this.setData({pickerQuery:e.detail.value});this.refreshPicker();},
  pickerCategory(e){this.setData({pickerFamily:eventData(e).name || ''});this.refreshPicker();},
  pickPiece(e){const id=eventData(e).id, ids=this.data.pickedIds;
    const limit=this.data.pickerMode==='fitting'?Math.min(6,store.MAX_OUTFIT_ITEMS):store.MAX_OUTFIT_ITEMS-(this.canvasReserved || 0);
    if(!ids.includes(id)&&ids.length>=limit)return this.toast('最多选择 '+limit+' 件');
    this.pickRequest=null;
    this.setData({assistBusy:false,assistAdjustment:'',assistReason:'',assistIds:(this.data.assistIds || []).filter(v=>v!==id),pickedIds:ids.includes(id)?ids.filter(v=>v!==id):[...ids,id]});this.refreshPicker();},
  finishPicker(){
    this.pickRequest=null;
    if(this.data.assistBusy)this.setData({assistBusy:false});
    if(this.canvasChannel){
      if(this.returningSelection)return;
      this.returningSelection=true;
      const ids=this.data.pickedIds.slice(),channel=this.canvasChannel;
      channel.emit('canvasSelection',ids);
      return wx.navigateBack({fail:()=>{this.returningSelection=false;this.toast('返回失败，请重试');}});
    }
    if(!this.data.pickedIds.length)return this.toast('请先选择衣物');
    this.openCommunity({action:'editor',itemIds:this.data.pickedIds,studio:true,occasion:this.data.pickerScene,fitting:this.data.pickerMode==='fitting'});},
  studioRemake(e){this.openCommunity({action:'remake',look:this.data.look.id,studio:true,fitting:eventData(e).mode==='fitting'});},
  managePerson(){this.go('gallery','人物照管理');this.refreshPortraits();},
  studioAddItem(){this.openCommunity({action:'editor',item:this.data.detail.id,studio:true});},
  studioHistory(e){const rec=this.data.fittingHistory.find(i=>i.id===eventData(e).id);if(!rec)return;this.setData({record:rec});this.go('fittingRecord','AI 穿搭结果');},
  historyFlag(){const record=this.data.record;if(this.persist(s=>{const rows=s.fittings || (s.fittings=[]);let row=rows.find(r=>r.id===record.id);
    if(!row){row={...record};rows.push(row);}row.starred=!record.starred;}))this.setData({record:{...record,starred:!record.starred}});},
  historyTab(e){this.setData({onlyStarred:eventData(e).on==='yes'});},
  removeRecord(){const id=this.data.record.id;wx.showModal({title:'删除试穿记录？',content:'已经保存的搭配会继续保留。',success:r=>{if(r.confirm && this.persist(s=>{
    s.fittings=(s.fittings || []).filter(row=>row.id!==id);s.hiddenFittings=[...new Set([...(s.hiddenFittings || []),id])];}))this.back();}});},
  async saveResult(){try{const path=await this.recordFile();
    await new Promise((resolve,reject)=>wx.saveImageToPhotosAlbum({filePath:path,success:resolve,fail:reject}));this.toast('已保存到相册');
  }catch(error){this.toast(error.message || '未能保存到相册');}},
  chooseStudioScene(e){this.setData({pickerScene:eventData(e).name});}
};
