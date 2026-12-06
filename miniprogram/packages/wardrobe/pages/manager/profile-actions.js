const api=require('../../../../shared/account-api');
const people=require('../../../../shared/person-photo');
const photo=require('../../utils/closet-photo');
const {prefsForEdit}=require('./daily-model');
const field=e=>e.currentTarget.dataset;
module.exports={
  openPersonal(e){
    const {section}=field(e);
    if(section==='preferences')return this.openPreferences();
    if(section==='profile')return this.setData({landingSheet:'profile',nameDraft:this.data.state.profile.name,avatarDraft:this.data.state.profile.avatar || ''});
    if(section==='night'){
      if(this.persist(s=>{s.settings.night=!s.settings.night;}))this.updateStatusBar(this.data.tab);
      return;
    }
    if(section==='gallery'){this.go('gallery','人物照管理');return this.refreshPortraits();}
    if(section==='library' || section==='favorites')return this.openLibrary(section==='favorites'?'收藏':'全部');
    if(section==='closet')return this.switchTab({detail:{tab:'closet'}});
    if(section==='reports')return this.openReports();
    if(section==='help')return this.go('memberHelp','帮助中心');
    if(section==='security')return this.go('memberSecurity','安全中心');
    if(section==='settings')return this.go('memberSettings','设置');
    if(section==='alerts')return this.go('memberAlerts','消息通知');
    this.setData({landingSheet:section,rewardError:'',rewardInput:''});
    this.loadRewards();
  },
  async editAvatar(){
    try{
      const file=await new Promise((resolve,reject)=>wx.chooseMedia({count:1,mediaType:['image'],sourceType:['album','camera'],success:resolve,fail:reject}));
      const path=await photo.save(file.tempFiles[0].tempFilePath);
      if(!this.unloaded && this.data.landingSheet==='profile')this.setData({avatarDraft:path});
    }catch(error){if(!/cancel/i.test(error.errMsg || ''))this.toast('头像读取失败');}
  },
  saveMemberProfile(){
    const name=(this.data.nameDraft || '').trim();
    if(!name)return this.toast('请填写昵称');
    if(this.persist(s=>{s.profile={...s.profile,name,avatar:this.data.avatarDraft || ''};}))this.closeLanding();
  },
  openPreferences(){
    const values={...this.data.state.profile.preferences};
    this.setData({prefDraft:values,prefGroups:prefsForEdit(values),landingSheet:'preferences',customGroup:'',customText:''});
  },
  togglePreference(e){
    const {group,name}=field(e),draft=this.data.prefDraft, prev=draft[group] || [];
    const next={...draft,[group]:prev.includes(name)?prev.filter(s=>s!==name):prev.concat(name)};
    this.setData({prefDraft:next,prefGroups:prefsForEdit(next)});
  },
  startCustom(e){this.setData({customGroup:field(e).group,customText:''});},
  addCustom(){const name=(this.data.customText || '').trim(),group=this.data.customGroup;if(!name)return;
    if(!this.data.prefDraft[group]?.includes(name))this.togglePreference({currentTarget:{dataset:{group,name}}});
    this.setData({customGroup:'',customText:''});
  },
  savePreferences(){if(this.persist(s=>{s.profile.preferences=this.data.prefDraft;}))this.closeLanding();},
  openLibrary(filter){this.setData({libraryFilter:filter,libraryEditing:false});this.go('memberLibrary','搭配灵感');this.refresh();},
  libraryTab(e){this.setData({libraryFilter:field(e).filter});this.refresh();},
  manageLibrary(){this.setData({libraryEditing:!this.data.libraryEditing});},
  libraryEntry(e){return this.data.library.find(l=>l.key===field(e).key);},
  openLibraryItem(e){
    const l=this.libraryEntry(e);if(!l)return;
    const event={currentTarget:{dataset:{id:l.id}}};if(l.kind==='image')this.studioHistory(event);else this.openLook(event);
  },
  starLibraryItem(e){
    const item=this.libraryEntry(e);if(!item)return;
    this.persist(s=>{
      const row=item.kind==='look'?s.looks.find(l=>l.id===item.id):(s.fittings || []).find(l=>l.id===item.id);
      if(!row)return;
      if(item.kind==='look')row.favorite=!row.favorite;else row.starred=!row.starred;
    });
  },
  removeLibraryItem(e){
    const item=this.libraryEntry(e);if(!item)return;
    wx.showModal({title:'删除这套搭配？',content:item.kind==='look'?'关联的穿搭日历记录也会移除。':'这张试穿图将从记录中移除。',confirmText:'删除',success:r=>{
      if(!r.confirm)return;
      this.persist(s=>{
        if(item.kind==='look'){s.looks=s.looks.filter(l=>l.id!==item.id);s.calendar=s.calendar.filter(d=>d.lookId!==item.id);}
        else {s.fittings=(s.fittings || []).filter(f=>f.id!==item.id);s.hiddenFittings=[...new Set([...(s.hiddenFittings || []),item.id])];}
      });
    }});
  },
  refreshPortraits(){const owner=api.cachedUser();this.setData({portraits:people.gallery(owner),personPhoto:people.savedPhoto(owner)});},
  async addPortrait(){
    if(this.selectingPortrait)return;this.selectingPortrait=true;let copy;
    try{
      const owner=api.cachedUser() || (await api.session()).userId;
      const file=await new Promise((resolve,reject)=>wx.chooseMedia({count:1,mediaType:['image'],sourceType:['album','camera'],success:resolve,fail:reject}));
      const photo=file.tempFiles?.[0];
      copy=await people.copyPhoto(photo?.tempFilePath,photo?.size);
      if(owner!==api.cachedUser() || this.unloaded)return;
      people.addPortrait(owner,copy);copy=null;this.refreshPortraits();
    }catch(error){if(!this.unloaded && !/cancel/i.test(error.errMsg || ''))this.toast(people.photoError(error));}
    finally{if(copy)people.discard(copy);this.selectingPortrait=false;}
  },
  portraitMenu(e){
    const path=field(e).path,owner=api.cachedUser();
    if(this.data.choosingPortrait){
      if(!owner || !people.gallery(owner).some(photo=>photo.path===path))return;
      people.chooseDefault(owner,path);
      return wx.navigateBack();
    }
    wx.showActionSheet({itemList:['预览人物照','设为默认','移除人物照'],success:r=>{
      if(!owner || owner!==api.cachedUser())return;
      if(r.tapIndex===0)return wx.previewImage({current:path,urls:this.data.portraits.map(p=>p.path)});
      if(r.tapIndex===1){people.chooseDefault(owner,path);return this.refreshPortraits();}
      this.confirmPortraitRemoval(owner,path);
    }});
  },
  deletePortrait(e){this.confirmPortraitRemoval(api.cachedUser(),field(e).path);},
  confirmPortraitRemoval(owner,path){
    if(!owner || !path)return;
    wx.showModal({title:'删除这张人物照？',confirmText:'删除',success:result=>{
      if(!result.confirm || this.unloaded || owner!==api.cachedUser())return;
      try{people.removePortrait(owner,path);this.refreshPortraits();}
      catch(error){this.toast(people.photoError(error));}
    }});
  },
  async loadRewards(){
    const token={};this.rewardsRequest=token;
    try{const rewards=await api.call('/wardrobe/rewards');
      if(!this.unloaded && token===this.rewardsRequest && rewards.code)this.setData({rewards,rewardError:''});
    }catch(error){if(!this.unloaded && this.rewardsRequest===token)this.setData({rewardError:error.message});}
  },
  async submitReward(e){
    if(this.data.rewardBusy)return;
    const action=field(e).action, input=(this.data.rewardInput || '').trim();
    if(action!=='check' && !input)return this.toast(action==='invite'?'请输入好友邀请码':'请填写帖子链接');
    this.rewardsRequest=null;this.setData({rewardBusy:true,rewardError:''});
    try{const rewards=await api.call('/wardrobe/rewards','POST',{action,code:input,link:input});
      if(!this.unloaded){this.setData({rewards,rewardInput:''});this.toast(action==='campaign'?'已提交，等待审核':'素豆已到账');}
    }catch(error){if(!this.unloaded)this.setData({rewardError:error.message});}
    finally{if(!this.unloaded)this.setData({rewardBusy:false});}
  },
  copyInvite(){if(this.data.rewards?.code)wx.setClipboardData({data:this.data.rewards.code});}
};
