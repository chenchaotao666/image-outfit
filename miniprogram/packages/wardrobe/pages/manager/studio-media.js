const drawLookPiece = require('../../../../shared/draw-look-piece');
const {recognitionCategories} = require('../../utils/garment-catalog');
const {recognitionPatch} = require('../../utils/recognition-items');
const api=require('../../../../shared/account-api');
const store=require('../../utils/closet-store');
const photo=require('../../utils/closet-photo');
const {dailyLayers}=require('./daily-model');
module.exports={
  selectGarmentCover(e){
    const image=e.currentTarget.dataset.src,d=this.data.detail;
    if(!image || ![d.image,...(d.pictures || [])].includes(image))return;
    this.updateGarment({image,pictures:[...new Set([d.image,...(d.pictures || [])])].filter(p=>p!==image)});
  },
  async addGarmentPicture(){
    const id=this.data.detail.id;if(this.addingPicture)return;this.addingPicture=true;
    try{
      const picked=await new Promise((resolve,reject)=>wx.chooseMedia({count:1,mediaType:['image'],sourceType:['album','camera'],success:resolve,fail:reject}));
      const image=await photo.save(picked.tempFiles[0].tempFilePath),d=this.data.detail;
      if(this.unloaded || this.data.screen!=='item' || d.id!==id)return;
      this.updateGarment({pictures:[...new Set([...(d.pictures || []),image])].filter(p=>p!==d.image)});
    }catch(error){if(!/cancel/i.test(error.errMsg || ''))this.toast('图片添加失败');}
    finally{this.addingPicture=false;}
  },
  previewGarment(){wx.previewImage({urls:[this.data.detail.image]});},
  deleteFromMenu(){this.closeStudio();this.deleteItem();},
  async rotateStudioPhoto() {
    if (this.data.photoRotating) return;
    const item = this.data.detail;
    this.setData({photoRotating:true});
    try {
      const file = await photo.transform(item.image,{x:0,y:0,rotation:90,flipX:1,flipY:1,scale:1},this);
      const image = await photo.save(file);
      if (this.data.screen === 'item' && this.data.detail.id === item.id && this.data.detail.image === item.image) this.updateGarment({image});
    } catch (error) {
      this.toast(error.message || '旋转图片失败，请重试');
    } finally {
      this.setData({photoRotating:false});
    }
  },
  async replaceStudioPhoto(){
    const id=this.data.detail.id;this.closeStudio();
    try{const file=await new Promise((resolve,reject)=>wx.chooseMedia({count:1,mediaType:['image'],sourceType:['album','camera'],success:resolve,fail:reject}));
      const image=await photo.save(file.tempFiles[0].tempFilePath);
      if(this.data.screen==='item' && this.data.detail.id===id)this.updateGarment({image});
    }catch(error){if(!/cancel/i.test(error.errMsg || ''))this.toast('图片更换失败');}
  },
  confirmCompleteAttributes(){wx.showModal({title:'AI 补全',content:'根据这件衣物的照片补充空缺信息，已填写的属性会保留。',confirmText:'开始补全',success:r=>{if(r.confirm)this.completeAttributes();}});},
  async completeAttributes(){
    const d=this.data.detail;
    if(this.data.fillingAttributes[d.id])return;
    this.setData({fillingAttributes:{...this.data.fillingAttributes,[d.id]:true}});
    const current = () => !this.unloaded && this.data.screen === 'item' && this.data.detail.id === d.id && this.data.detail.image === d.image;
    try {
      const image = await photo.dataUrl(d.image);
      const result = await api.call('/wardrobe/recognize','POST',{image,catalogVersion:2,categories:recognitionCategories(this.data.categories)});
      if (!current()) return;
      const items = result.items;
      if (!items.length) return this.toast('没有识别到衣物');
      let item = items[0];
      if (items.length > 1) {
        const index = await new Promise(resolve => wx.showActionSheet({alertText:'选择要补全的衣物',itemList:items.map(i=>i.label),
          success:r=>resolve(r.tapIndex), fail:()=>resolve(-1)}));
        if (!current() || !items[index]) return;
        item = items[index];
      }
      const patch = recognitionPatch(this.data.detail, item);
      const hasPatch = Object.keys(patch).length > 0;
      if (hasPatch && !this.updateGarment(patch)) return;
      if (this.data.detail.fabric?.length || patch.fabric) {
        return this.toast(hasPatch ? '已补全缺失的信息' : '未识别到可补充的新信息');
      }
      const type = this.data.detail.subcategory || item.subcategory;
      const likelyKnit = ['T恤','长袖T恤','Polo衫'].includes(type);
      const action = await new Promise(resolve => wx.showModal({
        title: '材质待确认',
        content: (hasPatch ? '其他可识别的信息已补全。' : '') + (likelyKnit
          ? '照片里的织纹不够清晰。这类上衣常用针织面料，对应“毛线/针织”选项，请对照实物确认。'
          : '从这张照片无法确定材质，可以对照实物或洗标选择。'),
        confirmText: likelyKnit ? '填为针织' : '选择材质',
        cancelText: '暂不填写',
        success: r => resolve(r.confirm),
        fail: () => resolve(false),
      }));
      if (!action || !current() || this.data.detail.fabric?.length) return;
      if (likelyKnit) {
        if (this.updateGarment({fabric:'毛线/针织'})) this.toast('已填写材质');
      } else {
        this.editAttribute({currentTarget:{dataset:{key:'fabric'}}});
      }
    }catch(error){if(current())this.toast(error.message || '识别失败，请重试');}finally{
      if(!this.unloaded){
        const pending={...this.data.fillingAttributes};
        delete pending[d.id];
        this.setData({fillingAttributes:pending});
      }
    }
  },
  async shareStudio(){
    if(this.exportingStudio)return;this.exportingStudio=true;
    const look=this.data.screen==='look'?this.data.look:null, item=this.data.detail;
    const pieces=look?look.layers:[{image:item.image,x:0,y:0,width:100,height:100}];
    try{const images=await Promise.all(pieces.map(layer=>new Promise((resolve,reject)=>wx.getImageInfo({src:layer.image,success:resolve,fail:reject}))));
      const ctx=wx.createCanvasContext('studio-poster',this);ctx.setFillStyle('#f0e7d8');ctx.fillRect(0,0,540,720);
      const bw=look?.portraitBoard?369:492,bx=(540-bw)/2;
      ctx.setFillStyle(look?.background==='transparent'?'#fffdf9':look?.background || '#fffdf9');ctx.fillRect(bx,24,bw,492);
      ctx.save();ctx.beginPath();ctx.rect(bx,24,bw,492);ctx.clip();
      pieces.forEach((layer,i)=>{const info=images[i],w=bw*layer.width/100,h=4.92*(layer.height || layer.width),scale=Math.min(w/info.width,h/info.height);
        const left=bx+bw*layer.x/100+(w-info.width*scale)/2, top=24+4.92*layer.y+(h-info.height*scale)/2;
        drawLookPiece(ctx,info.path,layer,left,top,info.width*scale,info.height*scale);});
      ctx.restore();ctx.setFillStyle('#342d23');ctx.setFontSize(30);ctx.fillText((look?.name || item?.name || '我的搭配').slice(0,16),28,580);
      ctx.setFontSize(19);ctx.fillText(look?look.occasion || '日常搭配':[item.family,item.color,item.season].filter(Boolean).join(' · '),28,624);
      await new Promise(resolve=>ctx.draw(false,resolve));
      const file=await new Promise((resolve,reject)=>wx.canvasToTempFilePath({canvasId:'studio-poster',destWidth:1080,destHeight:1440,success:resolve,fail:reject},this));
      if(!this.unloaded)this.setData({posterPath:file.tempFilePath,studioSheet:'share'});
    }catch{this.toast('海报生成失败，请重试');}finally{this.exportingStudio=false;}
  },
  async shareResult(){
    try{const path=await this.recordFile();
      if(wx.showShareImageMenu)wx.showShareImageMenu({path});else wx.previewImage({urls:[path]});
    }catch(error){this.toast(error.message || '分享图片读取失败');}
  },
  savePosterImage(){wx.saveImageToPhotosAlbum({filePath:this.data.posterPath,success:()=>this.toast('已保存海报'),fail:()=>this.toast('请检查相册权限')});},
  sendPosterImage(){if(wx.showShareImageMenu)wx.showShareImageMenu({path:this.data.posterPath});else wx.previewImage({urls:[this.data.posterPath]});},
  rerunRecord(){
    const rec=this.data.record, look=this.data.state.looks.find(l=>l.tryOnId===rec.id);
    if(look)return this.openCommunity({action:'remake',look:look.id,studio:true,fitting:true,regenerate:true});
    this.openCommunity({action:'record',record:rec.id,studio:true,fitting:true});
  },
  openStylist(){const hour=new Date().getHours();this.setData({chatGreeting:hour<6 || hour>=18?'晚上好':hour<12?'上午好':'下午好'});this.go('stylist','小奇');const prev=this.data.state.stylistChats?.[0];if(prev)this.showChat(prev);else this.newChat();},
  chatCards(messages,catalog,state){
    const garments=new Map(catalog.map(item=>[item.id,item]));
    return messages.map(message=>{
      const items=(message.itemIds || []).map(id=>garments.get(id)).filter(Boolean);
      const look=items.length && state.looks.find(row=>row.stylistMessageId===message.id);
      return {...message,items,layers:dailyLayers(items),missing:(message.itemIds || []).length-items.length,favorite:!!look?.favorite,
        scheduled:look && state.calendar.find(row=>row.lookId===look.id)?.date || ''};
    });
  },
  showChat(chat){this.setData({chatId:chat.id,chatMessages:this.chatCards(chat.messages,this.data.studioItems,this.data.state),chatInput:'',stylistBusy:false,stylistError:'',studioSheet:''});},
  searchSessions(e){
    const query=e.detail.value.trim().toLowerCase();
    const sessions=(this.data.state.stylistChats || []).filter(c=>[c.title,...c.messages.map(m=>m.content)].join(' ').toLowerCase().includes(query));
    this.setData({sessionQuery:e.detail.value,sessions});
  },
  renameSession(e){
    const id=e.currentTarget.dataset.id, chat=this.data.state.stylistChats.find(c=>c.id===id);
    if(!chat)return;
    wx.showModal({title:'重命名对话',editable:true,content:chat.title,success:r=>{
      if(!r.confirm || !r.content?.trim())return;
      if(this.persist(s=>{const row=s.stylistChats.find(c=>c.id===id);if(row)row.title=r.content.trim().slice(0,50);}))this.searchSessions({detail:{value:this.data.sessionQuery}});
    }});
  },
  deleteSession(e){
    const id=e.currentTarget.dataset.id;
    wx.showModal({title:'删除这段对话？',success:r=>{
      if(!r.confirm || !this.persist(s=>{s.stylistChats=(s.stylistChats || []).filter(c=>c.id!==id);}))return;
      if(this.data.chatId===id){this.newChat();this.setData({studioSheet:'sessions'});}
      if(this.pendingChats)this.pendingChats.delete(id);
      this.searchSessions({detail:{value:this.data.sessionQuery}});
    }});
  },
  toggleStylistMemory(e){this.persist(s=>{s.settings.useStylistMemory=e.detail.value;});},
  newChat(){this.showChat({id:store.uid(),messages:[]});},
  loadChat(e){const c=this.data.state.stylistChats?.find(row=>row.id===e.currentTarget.dataset.id);if(c)this.showChat(c);},
  stylistProfile(){this.setData({studioSheet:'stylistProfile'});},
  openStylistMemory(){this.setData({studioSheet:'memory',stylistMemory:this.data.state.stylistMemory || ''});},
  stylistAccountLink(e){this.closeStudio();this.openPersonal(e);},
  saveStylistMemory(){if(this.persist(s=>{s.stylistMemory=this.data.stylistMemory.trim();})){this.closeStudio();this.toast('穿搭记忆已保存');}},
  async askStylist(e){
    const question=(e.currentTarget.dataset.question || e.detail?.value || this.data.chatInput || '').trim(),id=this.data.chatId;
    if(!question || this.data.stylistBusy)return;
    if(!this.pendingChats)this.pendingChats=new Map();
    if(this.pendingChats.has(id))return;
    const token={};this.pendingChats.set(id,token);
    const history=this.data.chatMessages.map(({role,content,itemIds,id})=>({role,content,itemIds,id}));
    const user={id:store.uid(),role:'user',content:question};
    this.setData({stylistBusy:true,stylistError:'',chatInput:'',chatMessages:[...this.data.chatMessages,user]},()=>{
      if(this.data.screen==='stylist' && this.data.chatId===id){
        wx.pageScrollTo?.({selector:'#chat-turn-'+user.id,offsetTop:-(this.data.top+this.data.navHeight+8),duration:180});
      }
    });
    try{const items=this.data.studioItems.slice(0,160).map(({id,name,family,color,season,style,wearCount})=>({id,name,category:family,color,season,style,wearCount}));
      const owner=api.cachedUser() || (await api.session()).userId;
      const response=await api.call('/wardrobe/stylist','POST',{question,outfit:e.currentTarget.dataset.outfit || '',history:history.slice(-8),items,preference:this.data.state.settings.useStylistMemory===false?'':[this.data.state.stylistMemory,...Object.values(this.data.state.profile.preferences || {}).flat()].filter(Boolean).join('、')},owner);
      if(this.unloaded || owner!==api.cachedUser() || this.pendingChats.get(id)!==token)return;
      const chat={id,title:(history[0]?.content || question).slice(0,28),messages:[...history,user,{id:store.uid(),role:'assistant',content:response.reply,itemIds:response.itemIds}]};
      if(this.persist(s=>{chat.title=(s.stylistChats || []).find(c=>c.id===id)?.title || chat.title;s.stylistChats=[chat,...(s.stylistChats || []).filter(c=>c.id!==id)];}) && this.data.chatId===id)this.showChat(chat);
    }catch(error){if(this.data.chatId===id){this.showChat({id,messages:history});this.setData({stylistError:error.message || '获取建议失败',chatInput:question});}}
    finally{if(this.pendingChats.get(id)===token)this.pendingChats.delete(id);if(this.data.chatId===id)this.setData({stylistBusy:false});}
  },
  refineChat(e){this.setData({refineId:e.currentTarget.dataset.id,refineText:'',studioSheet:'refine'});},
  refineSuggestion(e){this.setData({refineText:e.currentTarget.dataset.text});},
  sendRefinement(){
    const text=(this.data.refineText || '').trim();
    const message=this.data.chatMessages.find(row=>row.id===this.data.refineId);
    if(!message || !text || this.data.stylistBusy)return;
    this.closeStudio();this.askStylist({currentTarget:{dataset:{question:'请微调这套搭配：'+text,outfit:message.items.map(i=>i.name).join('、')}}});
  },
  async recordFile(){
    const id=this.data.record.id;
    const view=this.selectComponent?.('#record-image');
    const image=(view?.properties?.fittingId===id && view.data.image) || (await api.call('/wardrobe/try-on/'+id)).image;
    if(typeof image!=='string')throw Error('试穿图片尚未就绪');
    const match=image.match(/^data:image\/(png|jpeg|webp);base64,(.+)$/);
    if(!match)throw Error('未能读取试穿图片');
    const file=wx.env.USER_DATA_PATH+'/tryon-'+encodeURIComponent(id)+'.'+(match[1]==='jpeg'?'jpg':match[1]);
    wx.getFileSystemManager().writeFileSync(file,match[2],'base64');return file;
  },
  async previewResult(){try{const file=await this.recordFile();wx.previewImage({urls:[file]});}catch(error){this.toast(error.message);}},
  recordFeedback(e){
    const feedback=e.currentTarget.dataset.rating, record=this.data.record;
    if(this.persist(s=>{const rows=s.fittings || (s.fittings=[]);let row=rows.find(r=>r.id===record.id);
      if(!row){row={...record};rows.push(row);}row.feedback=feedback;}))this.setData({record:{...record,feedback}});
  },
  scheduleChatLook(e) {
    const message = this.data.chatMessages.find(row => row.id === e.currentTarget.dataset.id);
    if (!message?.items.length) return;
    const date = e.detail.value;
    const state=store.read(), currentLook=state.looks.find(row=>row.stylistMessageId===message.id);
    const conflicts=state.calendar.filter(row=>row.date===date && row.lookId!==currentLook?.id);
    if(conflicts.length){
      this.setData({studioSheet:'planConflict',planDraft:{date,messageId:message.id,ids:conflicts.map(row=>row.id)},planNames:conflicts.map(row=>state.looks.find(l=>l.id===row.lookId)?.name).filter(Boolean).join('、')});return;
    }
    this.scheduleRecommendation(message,date,[]);
  },
  replaceChatPlan(){
    const {messageId,date,ids}=this.data.planDraft;
    const message=this.data.chatMessages.find(row=>row.id===messageId);
    if(!message)return this.closeStudio();
    this.closeStudio();this.scheduleRecommendation(message,date,ids);
  },
  recommendationLook(message,album){
    return store.read().looks.find(row=>row.stylistMessageId===message.id) || store.saveLook({
      name:message.items.slice(0,2).map(i=>i.name).join(' + '),stylistMessageId:message.id,
      layers:dailyLayers(message.items),background:'#ffffff',occasion:'日常',editor:'bangda'
    },album);
  },
  favoriteChat(e){
    const message=this.data.chatMessages.find(row=>row.id===e.currentTarget.dataset.id);
    if(!message?.items.length)return;
    try{
      const look=this.recommendationLook(message,'默认分类');
      if(look.favorite===message.favorite){
        this.persist(s=>{const row=s.looks.find(l=>l.id===look.id);if(row)row.favorite=!message.favorite;});
      }else this.refresh();
    }catch(error){this.toast(error.message || '收藏失败，请重试');}
  },
  scheduleRecommendation(message,date,replacedIds){
    try {
      const look=this.recommendationLook(message);
      store.schedule(date, look.id, replacedIds);
      this.refresh();
      this.toast('已安排到 ' + date);
    } catch (error) {
      this.toast(error.message || '安排失败，请重试');
    }
  },
  chatToOutfit(e){const m=this.data.chatMessages.find(m=>m.id===e.currentTarget.dataset.id);if(m?.items.length)this.openCommunity({action:'editor',studio:true,itemIds:m.items.map(i=>i.id)});}
};
