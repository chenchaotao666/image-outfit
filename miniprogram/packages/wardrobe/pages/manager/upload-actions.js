const {normalizeFabrics} = require('../../../../shared/garment-fabrics');
const photo = require('../../utils/closet-photo');
const cutouts = require('../../utils/closet-cutout');
const account = require('../../../../shared/account-api');
const { pairShoes, recognitionPatch } = require('../../utils/recognition-items');
const {describe} = require('./studio-model');
const {recognitionCategories, colors:studioColors} = require('../../utils/garment-catalog');
const shortSeason = {春季:'春',夏季:'夏',秋季:'秋',冬季:'冬',四季:'四季'};
const options = {
  brand:['361°','阿迪达斯(Adidas)','阿玛尼(Armani)','爱马仕(Hermes)','艾高(AIGLE)','安踏(Anta)'],
  fabric:require('../../../../shared/garment-fabrics').choices,
  size:['XXXS','XXS','XS','S','M','L','XL','XXL','XXXL','35','36','37'],
};
module.exports = {
  draftName(e){this.setData({'draft.name':e.detail.value});this.refreshUpload();},
  togglePhotoTools(){this.setData({showPhotoTools:!this.data.showPhotoTools});},
  stageUploadPhoto(path) {
    if (path.startsWith('data:image/')) return path;
    if (!this.uploadPhotoFiles) this.uploadPhotoFiles = new Map();
    if (!this.uploadPhotoFiles.has(path)) this.uploadPhotoFiles.set(path, null);
    return path;
  },
  endBatchUpload() {
    this.uploadPhotoFiles = null;
    this.recognizedDraftValues = null;
    this.retryCutout = null;
    this.cancelPhotoEditor();
    this.cancelPhotoAnalysis();
    this.studioUpload=false;this.autoRecognizeBatch=false;this.setData({uploadDrafts:[], uploadIndex:0,manualEntry:false,recognitionPreview:false});
  },
  async selectBatchDraft(index) {
    const draft = this.data.uploadDrafts[index];
    if (!draft || this.data.busy || index === this.data.uploadIndex) return;
    if (this.data.editingPhoto && !(await this.confirmPhoto())) return;
    this.setData({uploadIndex:index, draft, uploadMore:false,showRecognitionDetails:false});
    this.retryCutout = null;
    this.refreshUpload();
    this.cancelPhotoAnalysis();
    if(this.autoRecognizeBatch && !draft.recognized)await this.analyzeUploadPhoto();
  },
  cancelPhotoAnalysis() {
    this.analysisSession = null;
    this.setData({analysisStatus:''});
  },
  async analyzeUploadPhoto() {
    if (this.data.screen !== 'upload' || !this.data.draft?.image || this.data.busy || this.data.analysisStatus) return;
    if (this.data.editingPhoto && !(await this.confirmPhoto())) return;
    const draft = this.data.draft;
    const source = draft.originalImage || draft.image;
    const session = this.analysisSession = {};
    const current = () => this.analysisSession === session && this.data.screen === 'upload' && this.data.draft.image === draft.image;
    this.setData({analysisStatus:'分析中…'});
    try {
      const image = await photo.dataUrl(source);
      const response = await account.call('/wardrobe/recognize','POST',{image,catalogVersion:2,categories:recognitionCategories(this.data.categories)});
      if (!current()) return;
      const items = pairShoes(response.items);
      if (!items.length) return this.toast('未识别到服饰，可手动填写');
      const multiple = items.length > 1;
      const item = multiple ? await new Promise(resolve => wx.showActionSheet({
        alertText:'选择要抠出的服饰', itemList:items.map(candidate => candidate.label),
        success:result => resolve(items[result.tapIndex]), fail:() => resolve(null)
      })) : items[0];
      if (!item || !current()) return;
      this.retryCutout = null;
      let cutout;
      let message = multiple ? '未获取到这件服饰的轮廓，已保留原图' : '分析完成';
      if (multiple && (item.outlines?.length || item.garmentBox)) {
        this.setData({analysisStatus:'抠图中…'});
        try {
          cutout = await cutouts.removeBackground(image, false, item.garmentBox ? item : item.outlines, this);
          message = '已抠出所选服饰';
        } catch (error) {
          if (!current()) return;
          this.retryCutout = {preview:draft.image, source, selection:item.garmentBox ? item : item.outlines};
          message = error.message || '所选服饰抠图失败，点自动抠图可重试';
        }
        if (!current()) return;
      }
      const updated = {...this.data.draft,recognized:true};
      const previous = this.recognizedDraftValues?.get(source);
      if (multiple && previous && previous.label !== item.label) this.clearRecognizedValues(updated, source);
      if (multiple) {
        if (cutout) Object.assign(updated, {image:this.stageUploadPhoto(cutout), originalImage:source});
        if (updated.name === updated.category || updated.name === updated.subcategory) updated.name = '';
      }
      const patch = recognitionPatch(updated, item);
      Object.assign(updated, patch);
      if (!this.recognizedDraftValues) this.recognizedDraftValues = new Map();
      this.recognizedDraftValues.set(source, {label:item.label, values:{...(previous?.label===item.label ? previous.values : {}), ...patch}});
      this.studioUpload = true;
      this.setData({draft:updated});
      this.refreshUpload();
      this.toast(message);
    } catch (error) {
      if (current()) this.toast(error.status === 404 ? '当前后端缺少服饰识别接口' : '分析失败，可重试或手动填写');
    } finally {
      if (this.analysisSession === session) this.cancelPhotoAnalysis();
    }
  },
  clearRecognizedValues(draft, source) {
    const previous = this.recognizedDraftValues?.get(source);
    if (!previous) return;
    for (const [key,value] of Object.entries(previous.values)) {
      if (JSON.stringify(draft[key]) === JSON.stringify(value)) draft[key] = Array.isArray(value) ? [] : '';
    }
  },
  toggleRecognitionDetails(){this.setData({showRecognitionDetails:!this.data.showRecognitionDetails});},
  nextRecognitionDraft() {
    if (this.data.busy || this.data.analysisStatus || this.data.uploadIndex + 1 >= this.data.uploadDrafts.length) return;
    wx.pageScrollTo({scrollTop:0, duration:0});
    return this.selectBatchDraft(this.data.uploadIndex + 1);
  },
  async confirmRecognitionDraft(){
    if(this.data.busy || this.data.analysisStatus)return;
    if (!this.data.manualEntry && (!this.data.draft.category || !this.data.draft.color || !this.data.draft.season)) {
      const draft=this.data.draft;
      const key=!draft.category?'category':!draft.color?'color':'season';
      this.editAttribute({currentTarget:{dataset:{key}}});
      this.toast('请补充分类、颜色和季节后保存');
      return;
    }
    await this.saveItem();
  },
  restoreUploadPhoto() {
    const draft = this.data.draft;
    if (!draft.originalImage || this.data.busy) return;
    this.cancelPhotoEditor();
    this.cancelPhotoAnalysis();
    this.retryCutout = null;
    this.setData({draft:{...draft, image:draft.originalImage, originalImage:''}});
    this.refreshUpload();
  },
  toggleUploadMore() {
    this.setData({ uploadMore: !this.data.uploadMore });
  },
  refreshUpload() {
    const draft = this.data.draft;
    if (this.data.uploadDrafts?.length) this.setData({['uploadDrafts['+this.data.uploadIndex+']']:draft});
    const selected = draft.seasons?.length ? draft.seasons : (draft.season === '四季' ? ['春季','夏季','秋季','冬季'] : [draft.season].filter(Boolean));
    const studioForm = Boolean(this.studioUpload);
    const review = this.data.manualEntry || this.data.recognitionPreview;
    const detailSections = studioForm || review ? describe(draft) : [];
    const recognitionSummarySections = [];
    if (review) {
      const basic = detailSections[0];
      const fifthKey = basic.rows.some(row => row.key === 'sleeve') ? 'sleeve' : 'fabric';
      const visibleKeys = ['category', 'season', 'color', 'length', fifthKey];
      const visibleRows = visibleKeys.map(key => basic.rows.find(row => row.key === key));
      recognitionSummarySections.push({...basic, rows:visibleRows});
      detailSections[0] = {...basic, rows:[...visibleRows, ...basic.rows.filter(row => !visibleKeys.includes(row.key))]};
    }
    this.setData({
      studioForm, uploadDetailSections:detailSections, recognitionSummarySections,
      uploadSeasonText:selected.length===4?'四季':selected.map(s=>shortSeason[s] || s).join(''),
      uploadColorValue:studioColors[draft.color] || (this.data.colors.find(c=>c.name===draft.color)||{}).value || '#333',
      ratingHearts:[1,2,3,4,5].map(n=>n<=Number(draft.rating||3))
    });
  },
  openPhotoEditor() {
    if (this.data.editingPhoto || this.data.screen !== 'upload') return;
    this.cancelPhotoAnalysis();
    const source = this.data.draft.image;
    this.editorSession = {};
    this.setData({editingPhoto:true, editorImage:source, imageScale:1,imageRotation:0,imageFlipX:1,imageFlipY:1,imageX:0,imageY:0});
  },
  cancelPhotoEditor() {
    this.editorSession = null;
    this.imageDrag = null;
    this.setData({editingPhoto:false,editorImage:''});
  },
  transformPhoto(e) {
    if (this.data.busy) return;
    if (!this.data.editingPhoto) this.openPhotoEditor();
    const action=e.currentTarget.dataset.action;
    if(action==='larger')this.setData({imageScale:Math.min(4,this.data.imageScale+.1)});
    if(action==='smaller')this.setData({imageScale:Math.max(.2,this.data.imageScale-.1)});
    if(action==='horizontal')this.setData({imageFlipX:-this.data.imageFlipX});
    if(action==='vertical')this.setData({imageFlipY:-this.data.imageFlipY});
    if(action==='left'||action==='right')this.setData({imageRotation:this.data.imageRotation+(action==='left'?-90:90)});
  },
  imageDragStart(e) {
    if (this.data.busy) return;
    const {clientX:x,clientY:y} = e.touches[0];
    this.imageDrag = {x,y,started:e.timeStamp,mode:'',baseX:this.data.editingPhoto ? this.data.imageX : 0,
      baseY:this.data.editingPhoto ? this.data.imageY : 0};
  },
  imageDragMove(e) {
    const drag = this.imageDrag;
    if (!drag || this.data.busy) return;
    const dx = e.touches[0].clientX-drag.x, dy = e.touches[0].clientY-drag.y;
    if (!drag.mode) {
      if (Math.max(Math.abs(dx),Math.abs(dy)) < 3) return;
      const swipe = this.data.uploadDrafts?.length > 1 && e.timeStamp-drag.started < 300 && Math.abs(dx) > Math.abs(dy);
      drag.mode = swipe ? 'switch' : 'move';
    }
    if (drag.mode === 'switch') return;
    if (!this.data.editingPhoto) this.openPhotoEditor();
    const width=wx.getWindowInfo().windowWidth * 600 / 750;
    this.setData({imageX:drag.baseX+dx/width*100,imageY:drag.baseY+dy/width*100});
  },
  imageDragEnd(e){
    const drag = this.imageDrag;
    this.imageDrag = null;
    if (drag?.mode === 'switch' && e.changedTouches.length) {
      const dx = e.changedTouches[0].clientX-drag.x;
      if (Math.abs(dx) >= 30) return this.selectBatchDraft(this.data.uploadIndex - Math.sign(dx));
    }
  },
  imageDragCancel(){this.imageDrag=null;},
  async confirmPhoto() {
    if (this.data.busy || !this.editorSession) return false;
    const session = this.editorSession;
    this.setData({busy:true});
    try {
      const {editorImage,imageScale:scale,imageRotation:rotation,imageFlipX:flipX,imageFlipY:flipY,imageX:x,imageY:y} = this.data;
      const transformed = scale !== 1 || rotation % 360 !== 0 || flipX !== 1 || flipY !== 1 || x !== 0 || y !== 0;
      const image = transformed ? await photo.transform(editorImage,{scale,rotation,flipX,flipY,x,y},this) : editorImage;
      if (this.editorSession !== session || this.data.screen !== 'upload') return false;
      const draft = {...this.data.draft, image:transformed ? this.stageUploadPhoto(image) : image};
      this.setData({draft,editingPhoto:false,editorImage:''});
      this.refreshUpload();
      return true;
    }catch(error){this.toast('图片处理失败，请重试');return false;}
    finally{
      if (this.editorSession === session) {
        if (!this.data.editingPhoto) this.editorSession = null;
        this.setData({busy:false});
      }
    }
  },
  async photoAI() {
    if (this.data.busy || this.data.analysisStatus || this.data.screen !== 'upload') return;
    if (this.data.editingPhoto && !(await this.confirmPhoto())) return;
    const session = this.editorSession = {};
    const preview = this.data.draft.image;
    const retry = this.retryCutout?.preview === preview ? this.retryCutout : null;
    const original = retry ? retry.source : preview;
    this.setData({busy:true, photoProcessing:true});
    try {
      const image = await cutouts.removeBackground(original, false, retry?.selection, this);
      if (this.editorSession === session && this.data.screen === 'upload' && this.data.draft.image === preview) {
        this.retryCutout = null;
        this.setData({draft:{...this.data.draft,image:this.stageUploadPhoto(image),originalImage:this.data.draft.originalImage || original}});
        this.refreshUpload();
        this.toast('图片处理完成');
      }
    } catch (error) { if (this.editorSession === session) this.toast(error.message || '抠图失败，请重试'); }
    finally {
      if (this.editorSession === session) {
        this.editorSession = null;
        this.setData({busy:false,photoProcessing:false});
      }
    }
  },
  replaceUploadPhoto(){this.cancelPhotoAnalysis();this.setData({uploadType:'replacement'});this.choosePhoto({currentTarget:{dataset:{source:'album'}}});},
  editUploadField(e) {
    if(this.studioUpload && e.currentTarget.dataset.field!=='rating'){
      const field=e.currentTarget.dataset.field;
      this.editAttribute({currentTarget:{dataset:{key:field==='seasons'?'season':field}}});return;
    }
    if (this.data.busy) return;
    this.setData({purchaseCalendarOpen:false});
    const field=e.currentTarget.dataset.field;
    const titles={category:'选择分类',color:'选择相近色系',rating:'选择喜好',seasons:'选择季节',price:'价格',purchaseDate:'购入时间',brand:'选择品牌',fabric:'选择面料',size:'选择尺码',tags:'选择标签',location:'选择收纳位置',notes:'备注'};
    const now = new Date();
    const current=this.data.draft[field] || (field === 'purchaseDate' ? `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}` : '');
    const selected=this.data.draft.seasons || (this.data.draft.season==='四季'?['春季','夏季','秋季','冬季']:[this.data.draft.season]);
    this.setData({uploadField:field,uploadSheetTitle:titles[field],uploadValue:current == null ? '' : current,uploadSearch:'',uploadChoices:options[field]||[],uploadRecent:field==='fabric'?normalizeFabrics(this.data.state.uploadRecent?.fabric):this.data.state.uploadRecent?.[field]||[],uploadExpandedCategory:this.data.draft.category,uploadSeasons:['春季','夏季','秋季','冬季'].map(name=>({name,label:shortSeason[name],selected:selected.includes(name)})),sheet:'upload-field',uploadCategory:this.data.draft.category,uploadSubcategory:this.data.draft.subcategory});
    this.setData({uploadGroups:JSON.parse(JSON.stringify(this.data.state.uploadGroups?.[field] || [{name:field === 'location' ? '收纳位置' : '我建的标签',values:[]}]))});
  },
  chooseUploadOption(e){this.setData({uploadValue:e.currentTarget.dataset.value});},
  searchUploadOptions(e){const value=e.detail.value;this.setData({uploadSearch:value,uploadValue:value,uploadChoices:(options[this.data.uploadField]||[]).filter(v=>v.toLowerCase().includes(value.toLowerCase()))});},
  toggleUploadSeason(e){this.setData({uploadSeasons:this.data.uploadSeasons.map(s=>s.name===e.currentTarget.dataset.value?{...s,selected:!s.selected}:s)});},
  expandUploadCategory(e){this.setData({uploadExpandedCategory:this.data.uploadExpandedCategory===e.currentTarget.dataset.name?'':e.currentTarget.dataset.name});},
  chooseUploadCategory(e){this.setData({uploadCategory:e.currentTarget.dataset.category,uploadSubcategory:e.currentTarget.dataset.value||''});this.confirmUploadField();},
  confirmUploadField() {
    const field=this.data.uploadField,raw=String(this.data.uploadValue||'').trim(),value=field==='fabric'?normalizeFabrics(raw).join(' · '):raw;
    if(field==='price' && value && (!Number.isFinite(Number(value))||Number(value)<0))return this.toast('请输入有效价格');
    if(field==='category')this.setData({'draft.category':this.data.uploadCategory,'draft.subcategory':this.data.uploadSubcategory});
    else if(field==='seasons'){
      const seasons=this.data.uploadSeasons.filter(s=>s.selected).map(s=>s.name);
      if(!seasons.length)return this.toast('请选择至少一个季节');
      this.setData({'draft.seasons':seasons,'draft.season':seasons.length===4?'四季':seasons[0]});
    } else this.setData({['draft.'+field]:field==='rating'?Number(value)||3:value});
    if(['brand','fabric','size','tags','location'].includes(field)&&value)this.persist(state=>{state.uploadRecent=state.uploadRecent||{};state.uploadRecent[field]=[value,...(state.uploadRecent[field]||[]).filter(v=>v!==value)].slice(0,15);});
    if(field==='tags'||field==='location')this.persist(state=>{state.uploadGroups=state.uploadGroups||{};state.uploadGroups[field]=this.data.uploadGroups;});
    this.closeSheet();this.refreshUpload();
  },
  pickPurchaseDate(e){this.setData({uploadValue:e.detail.value});},
  openPurchaseCalendar() {
    const parts = String(this.data.uploadValue).split('-').map(Number);
    const now = new Date();
    this.setData({purchaseCalendarOpen:true, purchaseYear:parts[0] || now.getFullYear(), purchaseMonth:parts[1] || now.getMonth()+1});
    this.renderPurchaseCalendar();
  },
  renderPurchaseCalendar() {
    this.setData({purchaseDays:require('../../utils/closet-store').monthDays(this.data.purchaseYear,this.data.purchaseMonth,[])});
  },
  changePurchaseMonth(e) {
    const date = new Date(this.data.purchaseYear,this.data.purchaseMonth-1+Number(e.currentTarget.dataset.delta),1);
    this.setData({purchaseYear:date.getFullYear(),purchaseMonth:date.getMonth()+1});
    this.renderPurchaseCalendar();
  },
  selectPurchaseDay(e) {
    if (e.currentTarget.dataset.date) this.setData({uploadValue:e.currentTarget.dataset.date,purchaseCalendarOpen:false});
  },
  addUploadOption(){
    const value=this.data.uploadSearch.trim();if(!value)return this.toast('请输入内容');
    if(this.data.uploadField==='tags'||this.data.uploadField==='location'){
      if(this.data.uploadGroups.some(g=>g.name===value))return this.toast('分组已存在');
      this.setData({uploadGroups:[{name:value,values:[]},...this.data.uploadGroups],uploadSearch:''});return;
    }
    this.setData({uploadRecent:[...new Set([value,...this.data.uploadRecent])],uploadValue:value,uploadSearch:''});
  },
  openTagInput(e){this.setData({tagInputOpen:true,tagInput:'',tagGroupIndex:Number(e.currentTarget.dataset.index)||0});},
  closeTagInput(){this.setData({tagInputOpen:false});},
  saveTagInput(){const value=String(this.data.tagInput||'').trim();if(!value)return this.toast('请输入标签内容');const groups=this.data.uploadGroups.map((group,index)=>index===this.data.tagGroupIndex?{...group,values:[...new Set([...group.values,value])]}:group);this.setData({uploadGroups:groups,uploadValue:value,tagInputOpen:false});},
  discardUpload(){
    wx.showModal({title:'删除这张服饰图片？',content:'这张图片尚未保存的修改将被丢弃。',success:r=>{
      if (!r.confirm) return;
      this.cancelPhotoEditor();
      const {uploadDrafts,uploadIndex} = this.data;
      if (uploadDrafts.length > 1) {
        const drafts = uploadDrafts.filter((_,i)=>i!==uploadIndex);
        const index = Math.min(uploadIndex,drafts.length-1);
        this.setData({uploadDrafts:drafts,uploadIndex:index,draft:drafts[index],uploadMore:false});
        this.refreshUpload();
        this.cancelPhotoAnalysis();
      } else {
        this.endBatchUpload();
        this.stack=[];
        this.setData({draft:{},screen:'',tab:'closet'});
      }
    }});
  },
};
