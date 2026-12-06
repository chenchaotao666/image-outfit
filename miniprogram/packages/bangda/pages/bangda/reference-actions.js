const darkCardTones = require('../../../../shared/garment-dark-tones');
const {outfitOccasions} = require('../../../../shared/outfit-scenes');
const drawLookPiece = require('../../../../shared/draw-look-piece');
const documents=require('../../../../shared/account-document');
const catalog=require('../../utils/bangda-reference-data');
const {templates, arrangeTemplate, addTemplatePiece} = require('../../utils/outfit-templates');
const A=catalog.ASSET;
const navigation = require('../../../../shared/wardrobe-navigation');
const wardrobe = require('../../../../shared/closet-store');
function gridPiece(product, index) {
 return {...product, x:index%3*30+3, y:Math.floor(index/3)*30+4, size:31, z:index+1};
}
function bringPieceToFront(items, selected) {
 const others = items.filter(piece => piece !== selected);
 if (others.every(piece => piece.z < selected.z)) return items;
 const ordered = others.sort((a,b) => (a.z || 0) - (b.z || 0)).concat(selected);
 // Keep canvas nodes in place while a finger is dragging one of them.
 return items.map(piece => {
  const z = ordered.indexOf(piece) + 1;
  return piece.z === z ? piece : {...piece, z};
 });
}
function restoreBoard(saved, pieces, studio) {
 const squareToPortrait = studio && !saved?.portraitBoard;
 const background = saved?.background;
 return {
  portraitBoard:!!(studio || saved?.portraitBoard),
  boardColor:squareToPortrait && (!background || /^#(?:fff|ffffff)$/i.test(background)) ? 'transparent' : background || (studio ? 'transparent' : '#ffffff'),
  // Center the old square inside the 3:4 canvas, preserving physical layer dimensions.
  canvasItems:squareToPortrait ? pieces.map(piece=>({...piece,y:12.5+piece.y*.75,heightRatio:(piece.heightRatio || 1)*.75})) : pieces
 };
}
function arrangeStudioPieces(pieces) {
 const count=pieces.length;
 if(!count)return [];
 if(count===1)return [{...pieces[0],x:10,y:10,size:80,heightRatio:1,z:1}];
 const category=p=>[p.category,p.subcategory,p.title].join(' ');
 const top=pieces.find(p=>/上装|内搭|外套|衫|T恤|卫衣/.test(category(p)));
 const bottom=pieces.find(p=>p!==top && /下装|裤|半身裙/.test(category(p)));
 if(top && bottom && count<=3){
  return pieces.map(p=>p===top?{...p,x:5,y:3,size:56,heightRatio:.88,angle:-6,z:3}:
   p===bottom?{...p,x:count===2?28:7,y:42,size:54,heightRatio:1.02,angle:3,z:1}:{...p,x:66,y:40,size:30,heightRatio:.78,angle:3,z:2});
 }
 const cols=Math.ceil(Math.sqrt(count)),rows=Math.ceil(count/cols),cell=Math.min(94/cols,94/rows);
 return pieces.map((p,i)=>({...p,x:3+(i%cols)*cell,y:(100-cell*rows)/2+Math.floor(i/cols)*cell,size:cell-2,heightRatio:1,z:i+1}));
}
module.exports={
 support(){this.setData({sheet:'service',serviceTitle:'联系客服'});},
 categorySearch(e){const query=e.detail.value.trim();const group=catalog.categoryGroups.find(g=>g.name===this.data.categoryGroup);this.setData({categoryQuery:query,categorySections:group.sections.map(s=>({...s,items:s.items.filter(i=>!query||i.name.includes(query))})).filter(s=>s.items.length)});},
 chooseProfileImage(e){const key=e.currentTarget.dataset.key;wx.chooseMedia({count:1,mediaType:['image'],sourceType:['album','camera'],success:async result=>{try{const path=result.tempFiles[0].tempFilePath;let saved;if(wx.saveWardrobePhoto)saved=await wx.saveWardrobePhoto(path);else saved=await new Promise((resolve,reject)=>wx.getFileSystemManager().saveFile({tempFilePath:path,success:r=>resolve(r.savedFilePath),fail:reject}));if(key==='avatar') wardrobe.update(s=>{s.profile={...wardrobe.memberProfile(this.db.profile),avatar:saved};});this.db.profile[key]=saved;if(this.persist())this.refresh();}catch(error){wx.showToast({title:'图片保存失败，请重试',icon:'none'});}}});},
 async savePlain(){this.setData({plainExport:true,sheet:''});await new Promise(resolve=>this.setData({},resolve));await this.exportImage(true);this.setData({plainExport:false});},
 async savePoster(){await this.exportImage(false);},
 async exportImage(plain){
  if(this.exporting)return;this.exporting=true;if(!plain)this.setData({posterGenerating:true});
  try{const d=this.data,detail=d.detail,custom=d.view==='customPoster',height=plain?600:custom?800:850;const pieces=detail.image?[{image:detail.image,x:0,y:0,size:100,z:0}]:(detail.items||[]).slice().sort((a,b)=>a.z-b.z);const load=src=>new Promise((resolve,reject)=>wx.getImageInfo({src,success:resolve,fail:reject}));const images=await Promise.all(pieces.map(async piece=>({piece,info:await load(piece.editorImage||piece.image)})));const avatar=plain||custom?null:await load(this.db.profile.avatar);const ctx=wx.createCanvasContext('bangda-poster',this),size=plain?600:520,offset=plain?0:40,top=plain?0:115;
   const colors=['#ffffff','#ffffff','#f6f4e8','#ffffff','#fcf1e4','#ffffff','#f2f4f5'];ctx.setFillStyle(plain?'#ffffff':colors[d.posterStyle]||'#ffffff');ctx.fillRect(0,0,600,850);
   if(!plain&&([3,5].includes(d.posterStyle)||custom&&d.posterStyle===1)){ctx.setStrokeStyle(d.posterStyle===3?'#ded8d1':'#171717');ctx.setLineWidth(12);ctx.strokeRect(6,6,588,height-12);if(custom&&d.posterStyle===1){ctx.setLineWidth(2);ctx.strokeRect(18,18,564,height-36);}}
   if(!plain&&d.posterTitleEnabled){ctx.setFillStyle('#171717');ctx.setFontSize(48);ctx.fillText('TOTAL LOOK',40,74);}
   ctx.save();
   ctx.beginPath();
   ctx.rect(offset, top, size, size);
   ctx.clip();
   images.forEach(({piece:p,info})=>{const extent=p.size*size/100,height=extent*(p.heightRatio || 1),ratio=Math.min(extent/info.width,height/info.height),w=info.width*ratio,h=info.height*ratio;drawLookPiece(ctx,info.path,p,offset+p.x*size/100+(extent-w)/2,top+p.y*size/100+(height-h)/2,w,h);});
   ctx.restore();
   if(!plain){ctx.setFillStyle('#e7986b');ctx.setFontSize(22);if(d.posterPrice)ctx.fillText('¥'+(detail.priceText||detail.price),40,665);ctx.setFillStyle('#888888');ctx.setFontSize(18);if(d.posterAttributes)ctx.fillText((detail.style||detail.category||'')+' · '+(detail.season||''),40,695);if(d.posterExtra)ctx.fillText(d.posterExtra.slice(0,28),40,730);if(!custom){ctx.save();ctx.beginPath();ctx.arc(65,786,25,0,Math.PI*2);ctx.clip();ctx.drawImage(avatar.path,40,761,50,50);ctx.restore();ctx.setFillStyle('#333333');ctx.setFontSize(21);ctx.fillText(this.db.profile.name,110,781);ctx.setFillStyle('#aaaaaa');ctx.setFontSize(16);ctx.fillText((d.posterText||detail.title).slice(0,25),110,808);ctx.fillText('搭购',520,788);}}
   await new Promise(resolve=>ctx.draw(false,resolve));const file=await new Promise((resolve,reject)=>wx.canvasToTempFilePath({canvasId:'bangda-poster',width:600,height,destWidth:1200,destHeight:height*2,success:r=>resolve(r.tempFilePath),fail:reject},this));await new Promise((resolve,reject)=>wx.saveImageToPhotosAlbum({filePath:file,success:resolve,fail:reject}));wx.showToast({title:plain?'图片已保存':'海报已保存'});
  }catch(error){wx.showToast({title:'保存失败，请检查相册权限后重试',icon:'none'});}finally{this.exporting=false;if(!plain)this.setData({posterGenerating:false});}
 },
 readProfile(){
  this.profileVersion = documents.version('bangda');
  this.wardrobeVersion = documents.version('wardrobe');
  const saved = documents.read('bangda');
  if (saved) {
   const profile = {...this.db.profile, ...saved.profile};
   const identity = wardrobe.memberProfile(profile);
   this.db = {...this.db, ...saved, profile:{...profile, name:identity.name, avatar:identity.avatar || profile.avatar}};
  }
 },
 onShow(){
  if (!this.data.accountReady) return;
  if (this.awaitingPortrait) {
    this.awaitingPortrait = false;
    if (this.data.sheet === 'fitting') this.openFittingSettings();
  }
  this.readProfile();
  this.refresh();
 },
 async loadAccount(){
  if(this.loadingAccount)return;
  this.loadingAccount=true;this.setData({accountError:''});
  try{
   await documents.openWorkspace('bangda', 'wardrobe');
   this.showShop();this.enterWorkspace();this.setData({accountReady:true});
  }catch(error){this.setData({accountError:error.message||'读取搭购数据失败'});}
  finally{this.loadingAccount=false;}
 },
 showShop(){
  this.profileVersion = documents.version('bangda');
  this.wardrobeVersion = documents.version('wardrobe');
  this.history=[];const defaults={favorites:[],likes:[],outfits:[],topics:[],comments:{l10:[{id:'office-comment',author:'温凉',text:'好~',date:'11-18 20:30 广东'}]},profile:{name:'温凉',handle:'HN774857',bio:'',gender:'男',age:'26',height:'165',weight:'50',style:'简约率性',city:'',avatar:A+'avatar-self.jpg',background:A+'profile-photo.jpg'},privacy:{outfits:true,favorites:true,followers:true,following:true,products:true}};
  const saved=documents.read('bangda')||{};this.db=Object.assign({},defaults,saved);this.db.profile=Object.assign({handle:'HN774857',avatar:A+'avatar-self.jpg',background:A+'profile-photo.jpg',city:''},defaults.profile,saved.profile||{});this.db.privacy=Object.assign({outfits:true,favorites:true,followers:true,following:true,products:true},saved.privacy||{});
  const identity = wardrobe.memberProfile(this.db.profile);
  this.db.profile.name = identity.name;
  if (identity.avatar) this.db.profile.avatar = identity.avatar;
  const {statusBarHeight: top} = wx.getWindowInfo();
  const capsule = wx.getMenuButtonBoundingClientRect?.();
  const navHeight = capsule && capsule.height > 0 && capsule.top >= top
    ? capsule.height + 2 * (capsule.top - top) : 44;
  this.setData({top,navHeight,profile:this.db.profile,categoryGroups:catalog.categoryGroups,categoryGroup:'热门搜索',categorySections:catalog.categoryGroups[0].sections,colors:catalog.colors,occasions:catalog.occasions,styleTypes:catalog.types,filterStyles:catalog.styles,styleOptions:catalog.styleOptions,menuItems:catalog.menu,mineType:'搭配',mineTypes:['搭配','专题','分类','单品'],trayCollapsed:false,role:0,plainExport:false,categoryQuery:'',archiveStyles:[],shapeOptions:['H型','A型','梯型','O型','倒三角型'],stageOptions:['职场','学生党','孕期'],form:{},sheet:'',libraryFavorites:false});
 },
 enterWorkspace(){
  const entry = this.entry || {};
  this.deepEntry = Boolean(entry.action || entry.look);
  this.setData({studioEditor:!!entry.studio,occasions:entry.studio?outfitOccasions:catalog.occasions,personOnly:false});
  this.setData({ tab:'shop', title:'搭购' });
  const itemIds = Array.isArray(entry.itemIds) ? entry.itemIds : [entry.item].filter(Boolean);
  let selected = [];
  if (itemIds.length) {
    this.loadOwnedWardrobe();
    const byId = new Map(this.ownedPieces.map(piece => [piece.garmentId, piece]));
    selected = itemIds.map(id => byId.get(id)).filter(Boolean);
  }
  if (entry.action === 'person') {
    this.setData({selected:[]});this.startEditor();this.openFitting();
    this.setData({personOnly:true,fittingModel:'custom',title:'人物照'});
  } else if (entry.action === 'record') {
    const record=(wardrobe.read().fittings || []).find(row=>row.id===entry.record);
    const pieces=(record?.layers || []).map((layer,i)=>({...layer,id:layer.productId || (layer.itemId?'closet:'+layer.itemId:layer.id),garmentId:layer.itemId,size:layer.width,heightRatio:(layer.height || layer.width)/layer.width,z:i+1}));
    this.setData({selected:pieces});this.startEditor();this.setData({...restoreBoard(record,pieces,this.data.studioEditor),outfitOccasion:record?.occasion || '日常',outfitTitle:record?.title || ''});this.openFitting();
  } else if (entry.action === 'editor') {
    this.setData({ selected });
    this.startEditor();
    if(entry.occasion)this.setData({outfitOccasion:entry.occasion});
    if(entry.fitting && selected.length)this.openFitting();
    if (!selected.length) this.selectProducts({currentTarget:{dataset:{source:'wardrobe'}}});
  } else if (entry.action === 'remake') {
    const look = wardrobe.read().looks.find(saved => saved.id === entry.look);
    if (look) {
      const pieces = look.layers.map((layer,index) => ({
        id:layer.itemId ? 'closet:' + layer.itemId : layer.productId || 'layer:' + layer.id,
        garmentId:layer.itemId || '', image:layer.image, title:layer.title || look.name, category:layer.category || '', subcategory:layer.subcategory || '',
        price:layer.price || 0, angle:Number(layer.angle) || 0, flipped:Boolean(layer.flipped), x:layer.x, y:layer.y, size:layer.width, heightRatio:(layer.height || layer.width) / layer.width, z:index+1
      }));
      this.setData({ selected:pieces });
      this.startEditor();
      this.setData({ ...restoreBoard(look,pieces,this.data.studioEditor), outfitSeasons:look.seasons || [], remakeLookId:look.id, outfitTitle:look.name, note:look.caption || '', outfitOccasion:look.occasion || this.data.outfitOccasion,tryOnId:look.tryOnId || '',tryOnPieceIds:look.tryOnPieceIds || pieces.map(p=>p.id) });
    }
    if(entry.fitting && look){this.openFitting();if(entry.regenerate)this.changeFitting();}
  } else if (entry.action === 'archive') {
    this.settings({currentTarget:{dataset:{view:'archive'}}});
  } else if (entry.action === 'collection') {
    this.setData({ tab:'mine', title:'搭购收藏与专题', mineTab:'收藏' });
  } else if (entry.look) {
    this.openItem({currentTarget:{dataset:{id:entry.look}}});
  }
  this.refresh();
 },
 refresh(){
  const d=this.data;const productMode=d.tab==='products'||d.selectMode;let source=productMode?catalog.products:catalog.looks;
  if(productMode&&!d.query&&!d.category&&!Object.values(d.filters).some(Boolean)){
   const featured=d.selectMode?['p16','p17','p9','p26','p20']:['p0','p1','p2','p3','p21','p20','p12','p13'];
   source=featured.map(id=>catalog.products.find(p=>p.id===id)).filter(Boolean).concat(catalog.products.filter(p=>!featured.includes(p.id)));
  }
  if(d.selectMode && d.category==='内搭')source=['p18','p19','p8','p9'].map(id=>catalog.products.find(p=>p.id===id)).concat(catalog.products.filter(p=>!['p18','p19','p8','p9'].includes(p.id)));
  if(d.selectMode&&d.libraryFavorites)source=catalog.products.filter(p=>this.db.favorites.includes(p.id));
  if(productMode && !d.selectMode && d.category==='内搭'){
   const featured=['p8','p9','p10','p11'];
   source=featured.map(id=>catalog.products.find(p=>p.id===id)).concat(source.filter(p=>!featured.includes(p.id)));
  }
  const filters=Object.assign({},d.filters);if(productMode&&d.category)filters.category=d.category;
  let visible=catalog.filterItems(source,d.query,filters).map(p=>({...p,favorite:this.db.favorites.includes(p.id),liked:this.db.likes.includes(p.id),selected:d.selected.some(s=>s.id===p.id)}));
  if (d.selectMode && d.librarySource === 'wardrobe') {
    const query = (d.query || '').trim().toLowerCase();
    visible = (this.ownedPieces || []).filter(p => (!d.ownedCategory || p.category === d.ownedCategory)
      && (!d.ownedChild || p.subcategory === d.ownedChild)
      && [p.title,p.category,p.subcategory,p.color,p.brand].join(' ').toLowerCase().includes(query))
      .map(p => ({...p, selected:d.selected.some(s => s.id === p.id)}));
  }
  if(!productMode){if(d.sort==='热度')visible.sort((a,b)=>(b.hotRank||0)-(a.hotRank||0));if(d.sort==='新品')visible.sort((a,b)=>(b.newRank||0)-(a.newRank||0));if(d.sort==='价格')visible.sort((a,b)=>d.priceDescending?b.price-a.price:a.price-b.price);}
  const all=catalog.products.concat(catalog.looks,this.db.outfits);const collection=all.filter(p=>(d.mineTab==='收藏'?this.db.favorites:this.db.likes).includes(p.id));
  const counts={搭配:collection.filter(p=>p.id[0]!=='p').length,单品:collection.filter(p=>p.id[0]==='p').length,专题:this.db.topics.filter(t=>!t.kind||t.kind==='专题').length,分类:this.db.topics.filter(t=>t.kind==='分类').length};
  let localItems=d.mineTab==='搭配'?this.db.outfits:collection.filter(p=>d.mineType==='单品'?p.id[0]==='p':d.mineType==='搭配'?p.id[0]!=='p':false);
  this.setData({followingCount:(this.db.followedAuthors||[]).length,visible,localItems:localItems.map(p=>({...p,liked:this.db.likes.includes(p.id)})),topics:this.db.topics.filter(t=>d.mineTab==='搭配'?(!t.kind||t.kind==='专题'):t.kind===d.mineType),mineChips:(d.mineTab==='赞过'?['搭配','单品']:['搭配','专题','分类','单品']).map(name=>({name,count:counts[name]})),profile:this.db.profile,savedCount:this.db.outfits.length,favoriteCount:this.db.favorites.length,likeCount:this.db.likes.length,detailSelected:d.selected.some(p=>d.detail&&p.id===d.detail.id),filterCount:Object.values(d.filters).filter(Boolean).length,privacyRows:[['outfits','我的搭配'],['favorites','收藏搭配'],['followers','粉丝列表'],['following','关注列表'],['products','单品收藏']].map(([key,title])=>({key,title,enabled:this.db.privacy[key]}))});
 },
 setTab(e){const tab=e.currentTarget.dataset.tab;this.history=[];this.deepEntry=false;this.setData({tab,view:'main',title:{shop:'搭购',products:'搭购',mine:'我的'}[tab],sheet:'',query:'',filters:{},category:'',selectMode:false,libraryFavorites:false,mineType:'搭配'});this.refresh();wx.pageScrollTo({scrollTop:0,duration:0});},
 chooseCategory(e){const category=e.currentTarget.dataset.value;if(category==='更多'){this.go('categories','所有分类');return;}this.setData({category:this.data.category===category?'':category,query:''});this.refresh();},
 categoryGroup(e){const value=e.currentTarget.dataset.value;this.setData({categoryGroup:value,categoryQuery:'',categorySections:catalog.categoryGroups.find(g=>g.name===value).sections});},
 categoryOption(e){const value=e.currentTarget.dataset.value;let category=this.data.categoryGroup;if(category==='热门搜索')category=['上装','裤装','内搭','裙装','鞋子','包包','配饰'].includes(value)?value:'配饰';this.back();this.setData({category,query:value===category?'':value});if(value==='口红')this.setData({category:'彩妆'});this.refresh();},
 openFilter(){this.setData({sheet:'filter',draftFilters:{gender:'女',...this.data.filters}});},
 filterInput(e){this.setData({draftFilters:{...this.data.draftFilters,[e.currentTarget.dataset.key]:e.detail.value}});},
 applyFilter(){const f=this.data.draftFilters;if(f.min&&f.max&&Number(f.min)>Number(f.max)){wx.showToast({title:'最低价不能高于最高价',icon:'none'});return;}this.setData({filters:{...f},sheet:''});this.refresh();},
 toggleTray(){this.setData({trayCollapsed:!this.data.trayCollapsed});},
 startEditor(){
  this.garmentMeasurements = new Map();
  const trayTones = {};
  if (this.data.studioEditor) {
    for (const item of wardrobe.read().items) trayTones[item.id] = darkCardTones[item.color] || '#2c2825';
  }
  this.setData({garmentMetrics:{},trayTones});
  this.fittingSignature='';
  this.fittingRun=null;
  this.pendingFitting=null;
  this.fittingPhotoPicker=null;
  this.setData({showLookFitting:false,tryOnId:'',tryOnPieceIds:[],fittingResult:null,fittingBusy:false,fittingPersonPhoto:'',fittingModel:'custom'});
  const selected = this.data.selected;
  const canvasItems = this.data.studioEditor?arrangeStudioPieces(selected):selected.map(gridPiece);
  this.setData({portraitBoard:!!this.data.studioEditor,boardColor:this.data.studioEditor?'transparent':'#ffffff',outfitSeasons:[]});
  this.setData({remakeLookId:"",selectMode:false,selected,canvasItems,activeItem:selected.length ? selected[selected.length-1].id : '',layout:null,showTemplate:false,outfitTitle:'',note:'',outfitOccasion:this.data.studioEditor?'':'都市休闲'});
  this.go('editor',this.data.studioEditor?'搭配拼图':'搭配');
 },
 selectCanvas(e){
  const id=e.currentTarget.dataset.id,items=this.data.canvasItems;
  const index = items.findIndex(item => item.id === id);
  if (index >= 0) {
   const { x, y, size, heightRatio = 1 } = items[index];
   const height = size * heightRatio;
   const stacked = this.data.studioEditor ? bringPieceToFront(items, items[index]) : items;
   const changes = { activeItem:id };
   if (this.data.showLookFitting) changes.showLookFitting = false;
   if (stacked !== items) changes.canvasItems = stacked;
   if (x >= 100 || y >= 100 || x + size <= 0 || y + height <= 0) {
    const center = {x:(100-size)/2, y:(100-height)/2};
    if (changes.canvasItems) stacked[index] = {...stacked[index], ...center};
    else {
     changes['canvasItems[' + index + '].x'] = center.x;
     changes['canvasItems[' + index + '].y'] = center.y;
    }
   }
   this.setData(changes);
   return;
  }
  const product=this.data.selected.find(item=>item.id===id);
  if(!product)return;
  const offset=items.length%3;
  const next = addTemplatePiece(items,{...product,x:14+offset*25,y:12+offset*20,size:product.category==='鞋子'?22:34,z:items.length+1},this.data.layout);
  this.setData({activeItem:id,tryOnId:'',tryOnPieceIds:[],canvasItems:this.data.studioEditor ? bringPieceToFront(next,next[next.length-1]) : next});
 },
 selectGestureItem({id}){
  const {canvasItems,activeItem,studioEditor} = this.data;
  const piece = canvasItems.find(item => item.id === id);
  if (!piece) return;
  const next = studioEditor ? bringPieceToFront(canvasItems,piece) : canvasItems;
  if (next !== canvasItems) this.setData({activeItem:id,canvasItems:next});
  else if (activeItem !== id) this.setData({activeItem:id});
 },
 openItem(e){const id=e.currentTarget.dataset.id;const p=catalog.products.concat(catalog.looks,this.db.outfits).find(p=>p.id===id);
  if(!p)return;this.go(id[0]==='p'?'product':'look','');this.setData({detail:p,detailInWardrobe:wardrobe.read().looks.some(look=>look.sourceOutfitId===p.id),selectMode:false,pieceSlides:{},galleryIndex:0,detailSelected:this.data.selected.some(s=>s.id===id),favorite:this.db.favorites.includes(id),liked:this.db.likes.includes(id),comments:this.db.comments[id]||[]});this.setData({detailProducts:catalog.products.filter(x=>(p.productIds||[]).includes(x.id))});},
 pieceGalleryChange(e){this.setData({pieceSlides:{...this.data.pieceSlides,[e.currentTarget.dataset.id]:e.detail.current}});},
 galleryChange(e){this.setData({galleryIndex:Number(e.detail.current||0)});},
 galleryTab(e){this.setData({galleryIndex:Number(e.currentTarget.dataset.index)});},
 loadOwnedWardrobe(){
  const state = wardrobe.read();
  this.ownedPieces = wardrobe.filterItems(state.items).map(item => ({
   id:'closet:' + item.id, garmentId:item.id, image:item.image, title:item.name,
   category:item.category, subcategory:item.subcategory || '', color:item.color,
   season:item.season, brand:item.brand || '', price:0
  }));
  this.setData({ownedCategories:state.categories.filter(group => !group.hidden)});
 },
 selectProducts(e){
  const {source = 'catalog', favorite} = e.currentTarget.dataset;
  if(this.data.studioEditor && source === 'wardrobe'){
   this.loadOwnedWardrobe();
   const owned = new Set(this.ownedPieces.map(piece => piece.id));
   const selected = this.data.selected.filter(piece => owned.has(piece.id));
   const reserved = this.data.selected.length - selected.length;
   wx.navigateTo({
    url:navigation.wardrobePage+'?tab=closet&picker=canvas',
    events:{canvasSelection:ids => this.applyCanvasSelection(ids)},
    success:({eventChannel}) => eventChannel.emit('canvasStart',{ids:selected.map(p=>p.garmentId || p.id.slice(7)),reserved}),
    fail:()=>wx.showToast({title:'打开衣橱失败，请重试',icon:'none'})
   });
   return;
  }
  if(source === 'wardrobe') this.loadOwnedWardrobe();
  this.setData({selectMode:true,librarySource:source,libraryFavorites:!!favorite,query:'',category:'',filters:{},sheet:'',
   ownedCategory:'',ownedChildren:[],ownedChild:'',ownedCover:wardrobe.categoryCover('全部'),ownedScrollAnchor:'owned-all'});
  this.refresh();
 },
 applyCanvasSelection(ids){
  this.loadOwnedWardrobe();
  const owned = new Map(this.ownedPieces.map(p=>[p.garmentId,p]));
  const requested = [...new Set(ids)].map(id=>owned.get(id)).filter(Boolean);
  const kept = new Set(requested.map(p=>p.id));
  const ownedIds = new Set(this.ownedPieces.map(p=>p.id));
  const keepPiece = p=>!ownedIds.has(p.id) || kept.has(p.id);
  const selected = this.data.selected.filter(keepPiece);
  const existing = new Set(selected.map(p=>p.id));
  const added = requested.filter(p=>!existing.has(p.id));
  if(!added.length && selected.length===this.data.selected.length)return;
  let canvasItems = this.data.canvasItems.filter(keepPiece);
  if(added.length && this.data.layout==null){
   const existingLayout=arrangeStudioPieces(this.data.canvasItems);
   const untouched=this.data.canvasItems.every((p,i)=>{
    const original=existingLayout[i];
    return !p.angle && !p.flipped && p.x===original.x && p.y===original.y && p.size===original.size &&
      (p.heightRatio || 1)===(original.heightRatio || 1) && p.z===original.z;
   });
   const arranged=arrangeStudioPieces(canvasItems.concat(added));
   if(untouched)canvasItems=arranged;
   else{
    const top=Math.max(0,...canvasItems.map(p=>p.z || 0));
    canvasItems=canvasItems.concat(arranged.slice(canvasItems.length).map((p,i)=>({...p,z:top+i+1})));
   }
  }else{
   for(const piece of added)canvasItems=addTemplatePiece(canvasItems,gridPiece(piece,canvasItems.length),this.data.layout);
  }
  const activeItem=added.length?added[added.length-1].id:this.data.activeItem;
  this.setData({selected:selected.concat(added),canvasItems,activeItem:canvasItems.some(p=>p.id===activeItem)?activeItem:'',
   tryOnId:'',tryOnPieceIds:[]});
  this.refresh();
 },
 chooseOwnedCategory(e){
  const name = e.currentTarget.dataset.name;
  const group = this.data.ownedCategories.find(item => item.name === name);
  this.setData({ownedCategory:name,ownedChildren:wardrobe.visibleChildren(group),ownedChild:'',ownedCover:wardrobe.categoryCover(name),
   ownedScrollAnchor:group ? 'owned-' + group.id : 'owned-all'});
  this.refresh();
 },
 chooseOwnedChild(e){
  const name = e.currentTarget.dataset.name;
  this.setData({ownedChild:this.data.ownedChild === name ? '' : name});
  this.refresh();
 },
 confirmProducts(){this.setData({selectMode:false,view:'editor',title:'搭配',sheet:''});},
 addProduct(e){
  const id=e.currentTarget.dataset.id;
  const {selected,canvasItems,selectMode}=this.data;
  if(selected.some(p=>p.id===id)){this.removeSelected(e);return;}
  const product=(this.ownedPieces || []).find(p=>p.id===id) || catalog.products.find(p=>p.id===id);
  if(!product)return;
  if(selected.length >= wardrobe.MAX_OUTFIT_ITEMS){wx.showToast({title:`最多选择 ${wardrobe.MAX_OUTFIT_ITEMS} 件单品`,icon:'none'});return;}
  const changes={selected:selected.concat(product),trayCollapsed:false};
  if(selectMode){
   changes.tryOnId='';changes.tryOnPieceIds=[];
   changes.canvasItems=addTemplatePiece(canvasItems, gridPiece(product,canvasItems.length), this.data.layout);
   changes.activeItem=id;
  }
  this.setData(changes);
  this.refresh();
 },
 useTemplate(e){
  const layout = Number(e.currentTarget.dataset.value);
  if (!templates[layout]) return;
  this.setData({layout, showTemplate:true, canvasItems:arrangeTemplate(this.data.canvasItems, layout), sheet:''});
 },
 toggleTemplate(){this.setData({showTemplate:!this.data.showTemplate});},
 mineSwitch(e){const key=e.currentTarget.dataset.key;this.setData({[key]:e.currentTarget.dataset.value,...(key==='mineTab'?{mineType:'搭配'}:{})});this.refresh();},
 tapProfileHeader(){if(this.data.view==='main')this.editProfile();},
 editProfile(){this.go('profile','修改资料');},
 profileField(e){const key=e.currentTarget.dataset.key;this.setData({editKey:key,editValue:this.db.profile[key]||'',editOriginal:this.db.profile[key]||''});this.go('profileField',{name:'编辑昵称',handle:'编辑用户号',bio:'编辑简介',gender:'选择性别',background:'选择背景图'}[key]||'编辑资料');},
 profileInput(e){this.setData({editValue:e.detail.value});},
 profileChoice(e){this.setData({editValue:e.currentTarget.dataset.value});},
 saveProfileField(){const key=this.data.editKey,value=this.data.editValue.trim();if(key==='name'&&!value){wx.showToast({title:'请输入昵称',icon:'none'});return;}if(key==='handle'&&!/^(?=.*[A-Za-z])[A-Za-z0-9_]{6,15}$/.test(value)){wx.showToast({title:'用户号需为6–15位字母、数字或下划线',icon:'none'});return;}if (key === 'name') {
   try { wardrobe.update(s => { s.profile = {...wardrobe.memberProfile(this.db.profile), name:value}; }); }
   catch { wx.showToast({title:'昵称保存失败，请重试',icon:'none'});return; }
  }
  this.db.profile[key]=value;if(!this.persist())return;this.back();this.refresh();},
 profileCity(){this.setData({sheet:'city',cityDraft:this.db.profile.city||'天津 河东',cityProvinces:['北京','上海','天津','重庆','黑龙江','广东','浙江','江苏','四川','福建'],cityIndexes:[2,1,0],cityAreas:['和平','河东','河西','南开'],cityDistrict:'河东'});},
 cityPickerChange(e){const previous=this.data.cityIndexes,[province,area]=e.detail.value;const name=this.data.cityProvinces[province],map={'北京':['东城','西城','朝阳','海淀'],'上海':['黄浦','徐汇','长宁','静安'],'天津':['和平','河东','河西','南开'],'重庆':['渝中','江北','南岸'],'黑龙江':['哈尔滨','齐齐哈尔','牡丹江'],'广东':['广州','深圳','珠海'],'浙江':['杭州','宁波','温州'],'江苏':['南京','苏州','无锡'],'四川':['成都','绵阳','德阳'],'福建':['福州','厦门','泉州']};const areas=map[name],index=previous[0]===province?Math.min(area,areas.length-1):0;this.setData({cityIndexes:[province,index,0],cityAreas:areas,cityDistrict:areas[index],cityDraft:name+' '+areas[index]});},
 cityChange(e){const value=e.detail.value;this.setData({cityDraft:Array.isArray(value)?value.join(' '):value});},
 saveCity(){this.db.profile.city=this.data.cityDraft;this.persist();this.refresh();this.closeSheet();},
 settings(e){const view=e.currentTarget.dataset.view;if(view==='profile'){this.editProfile();return;}if(view==='wardrobe'){navigation.openTab('closet');return;}if(['service','business','wallet'].includes(view)){this.setData({sheet:'service',serviceTitle:{service:'联系客服',business:'商务合作',wallet:'我的钱包'}[view]});return;}if(view==='archive')this.setData({form:{...this.db.profile},archiveStyles:this.db.profile.archiveStyles||[],styleOptions:catalog.styleOptions.map(s=>({...s,checked:(this.db.profile.archiveStyles||[]).includes(s.name)}))});this.go(view,{privacy:'隐私设置',orders:'自购订单',account:'',certification:'搭配认证',archive:'形象资料'}[view]);},
 archiveRange(e){const key=e.currentTarget.dataset.key,value=e.detail.value,form={...this.data.form,[key]:value};if(key==='birthday'){const date=new Date(value),now=new Date();form.age=String(now.getFullYear()-date.getFullYear()-(now.getMonth()<date.getMonth()||now.getMonth()===date.getMonth()&&now.getDate()<date.getDate()?1:0));}this.setData({form});},
 archiveStyle(e){const name=e.currentTarget.dataset.value;let styles=this.data.archiveStyles;if(styles.includes(name))styles=styles.filter(s=>s!==name);else if(styles.length<5)styles=styles.concat(name);else{wx.showToast({title:'最多选择5项风格',icon:'none'});return;}this.setData({archiveStyles:styles,styleOptions:catalog.styleOptions.map(s=>({...s,checked:styles.includes(s.name)}))});},
 saveArchive(){this.db.profile={...this.db.profile,...this.data.form,archiveStyles:this.data.archiveStyles};if(!this.persist())return;this.back();this.refresh();},
 detectStyle(){wx.navigateTo({url:'/packages/analysis/pages/detect/index'});},
 chooseRole(e){this.setData({role:Number(e.currentTarget.dataset.index)});},
 roleNext(){this.setData({sheet:'service',serviceTitle:'搭配认证'});},
 accountAction(e){const action=e.currentTarget.dataset.action;if(action==='phone'){this.setData({sheet:'phoneConfirm'});return;}if(action==='verify'){this.go('certification','搭配认证');return;}if(action==='delete'){this.setData({deletePhrase:''});this.go('deleteAccount','注销确认');return;}this.setData({sheet:'service',serviceTitle:'账号绑定'});},
 phonePage(){this.go('phone','');this.setData({phoneNumber:'',phoneCode:''});},
 sendCode(){wx.showToast({title:'短信服务尚未接入，未发送验证码',icon:'none'});},
 deleteAccount(){if(this.data.deletePhrase!=='我要注销'){wx.showToast({title:'请输入我要注销',icon:'none'});return;}wx.showToast({title:'账号注销功能尚未开放',icon:'none'});},
 newTopic(e){const kind=e&&e.currentTarget.dataset.kind||'专题';this.setData({topicKind:kind,topicName:kind==='专题'?'我的专题':'',topicDescription:'',selectedTopicItems:[],editingTopic:'',manageTab:'简介'});this.go('topicEdit','创建'+kind);},
 editTopic(){const t=this.data.topic;this.setData({topicKind:t.kind||'专题',topicName:t.title,topicDescription:t.description,selectedTopicItems:t.items.slice(),editingTopic:t.id,manageTab:'简介',manageSelected:[]});this.go('topicEdit',(t.kind||'专题')+'管理');this.updateManageItems();},
 saveTopic(){if(!this.data.topicName.trim()){wx.showToast({title:'请输入名称',icon:'none'});return;}const topic={id:this.data.editingTopic||'t'+Date.now(),kind:this.data.topicKind||'专题',title:this.data.topicName.trim(),description:this.data.topicDescription,items:this.data.selectedTopicItems};const idx=this.db.topics.findIndex(t=>t.id===topic.id);if(idx<0)this.db.topics.unshift(topic);else this.db.topics[idx]=topic;if(!this.persist())return;this.back();if(this.data.view==='topic')this.setData({topic,topicItems:this.allTopicItems(topic)});this.refresh();},
 openTopic(e){const t=this.db.topics.find(t=>t.id===e.currentTarget.dataset.id);this.setData({topic:t,topicKind:t.kind||'专题',topicItems:this.allTopicItems(t)});this.go('topic','');},
 manageTab(e){this.setData({manageTab:e.currentTarget.dataset.value,manageSelected:[]});this.updateManageItems();},
 updateManageItems(){const inside=this.data.selectedTopicItems;const all=this.db.outfits.concat(catalog.looks.filter(p=>this.db.favorites.includes(p.id)));this.setData({manageItems:all.filter(p=>this.data.manageTab==='可加入搭配'?!inside.includes(p.id):inside.includes(p.id)).map(p=>({...p,checked:(this.data.manageSelected||[]).includes(p.id)}))});},
 manageSelect(e){const id=e.currentTarget.dataset.id,ids=this.data.manageSelected||[];this.setData({manageSelected:ids.includes(id)?ids.filter(x=>x!==id):ids.concat(id)});this.updateManageItems();},
 manageSave(){const selected=this.data.manageSelected||[];const items=this.data.manageTab==='可加入搭配'?[...new Set(this.data.selectedTopicItems.concat(selected))]:this.data.selectedTopicItems.filter(x=>!selected.includes(x));this.setData({selectedTopicItems:items,manageSelected:[]});const topic=this.db.topics.find(t=>t.id===this.data.editingTopic);topic.items=items;this.persist();this.updateManageItems();this.setData({topic:{...topic},topicItems:this.allTopicItems(topic)});},
 showAuthor(){this.setData({authorFollowed:(this.db.followedAuthors||[]).includes(this.data.detail.author),author:this.data.detail.author,authorImage:this.data.detail.authorAvatar||A+'avatar-default.jpg',authorLooks:catalog.looks.slice(0,4)});this.go('author','');},
 toggleAuthorFollow(){
  const author=this.data.author,followed=this.db.followedAuthors||[];
  this.db.followedAuthors=followed.includes(author)?followed.filter(name=>name!==author):followed.concat(author);
  if(this.persist())this.setData({authorFollowed:this.db.followedAuthors.includes(author)});
 },
 showPoster(e){const custom=e&&e.currentTarget.dataset.custom;this.setData({posterStyle:custom?1:0,posterText:'搭购上这套穿搭非常棒，分享给你～',posterScale:1,posterTool:'',posterExtra:'',posterInput:'',posterTitleEnabled:true,posterPrice:false,posterAttributes:false});this.go(custom?'customPoster':'poster',custom?'定制海报':'');},
 posterTool(e){const tool=e.currentTarget.dataset.value;if(tool==='模板'){this.setData({sheet:'posterTemplates'});return;}if(tool==='标题'){this.setData({posterTitleEnabled:!this.data.posterTitleEnabled});return;}if(tool==='价格'){this.setData({posterPrice:!this.data.posterPrice});return;}if(tool==='属性'){this.setData({posterAttributes:!this.data.posterAttributes});return;}this.setData({posterTool:tool});},
 posterTemplate(e){this.setData({posterStyle:Number(e.currentTarget.dataset.index),sheet:''});},
 posterZoom(e){this.setData({posterScale:Math.max(.5,Math.min(1.4,this.data.posterScale+Number(e.currentTarget.dataset.step)))});},
 posterAddText(){this.setData({posterExtra:this.data.posterInput||'',posterInput:''});},
 buy(){wx.showModal({title:'参考商品',content:'此页面为参考商品展示，尚未接入真实购买，不会产生订单或扣款。',showCancel:false});},
 closeSheet(){this.setData({sheet:''});if(this.data.personOnly){this.setData({personOnly:false});this.triggerEvent('exitpanel');}},
 back(){
  if(this.data.sheet){this.closeSheet();return;}
  if(this.data.selectMode){this.confirmProducts();return;}
  const prev=this.history.pop();
  if(!prev || (prev.view === 'main' && this.deepEntry)){
   this.triggerEvent('exitpanel');
   return;
  }
  this.setData({...prev,sheet:''});
  this.refresh();
 }
};
