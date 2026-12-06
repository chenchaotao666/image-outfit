const api=require('../../../../shared/account-api');
const store=require('../../utils/closet-store');
const base='/product-library';
const image=(id,type)=>api.BASE+'/catalog-images/'+id+'/'+type;
const selected=e=>e.currentTarget.dataset;
const emptyFilters=()=>({color:'',season:'',brand:''});
function owned(){return new Set(store.read().items.map(i=>i.catalogProductId).filter(Boolean));}
module.exports={
  openProductLibrary(){
    this.closeStudio();
    this.setData({catFamily:'',catSub:'',catFilters:emptyFilters(),catRows:[],catGroups:[],catError:'',catMore:false});
    this.go('productLibrary','衣物库');this.loadCatalog(false);
  },
  async loadCatalog(append=false){
    const token={};this.catalogRequest=token;
    const {catFamily,catSub,catFilters,catRows}=this.data;
    const params={category:catFamily,subcategory:catSub,...catFilters,offset:append?catRows.length:0};
    const query=Object.entries(params).map(([k,v])=>k+'='+encodeURIComponent(v)).join('&');
    this.setData({catLoading:true,catError:'',...(!append?{catRows:[],catMore:false,catScroll:0}:{})});
    try{
      const data=await api.call(base+'?'+query);
      if(this.unloaded||token!==this.catalogRequest||this.data.screen!=='productLibrary')return;
      const ids=owned();
      const rows=data.rows.map(r=>({...r,thumb:image(r.id,'thumb'),owned:ids.has(r.id)}));
      const groups=Object.keys(data.categories);
      const subs=catFamily?data.categories[catFamily]||[]:[];
      const options={color:data.colors,brand:data.brands,season:data.seasons};
      this.setData({catRows:append?[...catRows,...rows]:rows,catGroups:groups,catSubs:subs,catMore:data.more,catOptions:options});
    }catch(e){if(token===this.catalogRequest&&!this.unloaded)this.setData({catError:e.message});}
    finally{if(token===this.catalogRequest&&!this.unloaded)this.setData({catLoading:false});}
  },
  catalogMore(){if(this.data.catMore&&!this.data.catLoading)this.loadCatalog(true);},
  catalogRetry(){this.loadCatalog(!!this.data.catRows.length);},
  catalogCategory(e){
    const {group,value}=selected(e);
    this.setData(group==='family'?{catFamily:value||'',catSub:''}:{catSub:value||''});
    this.loadCatalog();
  },
  catalogFilters(){
    this.setData({catEdit:{...this.data.catFilters},catFilterFields:[{key:'color',label:'颜色'},{key:'season',label:'季节'},{key:'brand',label:'品牌'}].map(f=>({...f,options:this.data.catOptions?.[f.key]||[]})),studioSheet:'catalogFilters'});
  },
  catalogFilterPick(e){const {key,value}=selected(e);this.setData({catEdit:{...this.data.catEdit,[key]:value||''}});},
  catalogFilterDone(e){
    this.setData({catFilters:selected(e).reset?emptyFilters():this.data.catEdit,studioSheet:''});this.loadCatalog();
  },
  async catalogPreview(e){
    const id=selected(e).id;this.catalogPreviewId=id;
    this.setData({catProduct:null,catPreviewError:'',studioSheet:'catalogPreview'});
    try{
      const r=await api.call(base+'/'+id);
      if(this.unloaded||this.catalogPreviewId!==id||this.data.studioSheet!=='catalogPreview')return;
      this.setData({catProduct:{...r,image:image(id,'photo'),owned:owned().has(id),summary:[r.brand,r.shade||r.color,r.fabric,...r.seasons].filter(Boolean).join(' · ')}});
    }catch(err){if(!this.unloaded&&this.catalogPreviewId===id)this.setData({catPreviewError:err.message});}
  },
  async catalogAdd(){
    const product=this.data.catProduct;if(!product||this.catalogAdding||owned().has(product.id))return;
    const owner=api.cachedUser();this.catalogAdding=true;this.setData({catAdding:true});
    try{
      const {photoId,...draft}=await api.call(base+'/'+product.id+'/import','POST',{},owner);
      if(this.unloaded||api.cachedUser()!==owner)return;
      if(!owned().has(product.id))store.addItem({...draft,image:api.BASE+'/wardrobe/photos/'+photoId});
      this.refresh();
      this.setData({catRows:this.data.catRows.map(r=>r.id===product.id?{...r,owned:true}:r)});
      if(this.data.catProduct?.id===product.id)this.setData({'catProduct.owned':true});
      this.toast('已加入我的衣橱');
    }catch(err){if(!this.unloaded)this.toast(err.message);}
    finally{this.catalogAdding=false;if(!this.unloaded)this.setData({catAdding:false});}
  },
  async catalogChannels(){
    const personal=this.data.screen==='item',item=personal?this.data.detail:this.data.catProduct;
    const id=personal?item.catalogProductId:item.id;
    this.setData({catReturnPreview:!personal,studioSheet:'catalogChannels',catLinks:[],catLinkMessage:'',catLinkLoading:!!id,catPersonalUrl:personal?item.purchaseUrl||'':''});
    const token={};this.channelRequest=token;if(!id)return;
    try{
      const r=await api.call(base+'/'+id+'/channels');
      if(this.unloaded||token!==this.channelRequest||this.data.studioSheet!=='catalogChannels')return;
      this.setData({catLinks:r.channels,catLinkMessage:r.published?'':'该款色已下架'});
    }catch(e){if(!this.unloaded&&token===this.channelRequest)this.setData({catLinkMessage:e.message});}
    finally{if(!this.unloaded&&token===this.channelRequest)this.setData({catLinkLoading:false});}
  },
  catalogCopy(e){const url=selected(e).url;if(url)wx.setClipboardData({data:url});},
  catalogShop(e){
    const row=this.data.catLinks[selected(e).index];if(row?.active&&row.appId)wx.navigateToMiniProgram({appId:row.appId,path:row.path,fail:err=>{if(!/cancel/i.test(err.errMsg||''))this.toast('未能打开店铺');}});
  },
  catalogPersonalLink(){
    const id=this.data.detail.id;
    wx.showModal({title:'我的购买链接',editable:true,content:this.data.catPersonalUrl||'',placeholderText:'粘贴商品链接',success:r=>{
      if(!r.confirm||this.data.detail?.id!==id)return;
      const url=(r.content||'').trim();
      if(url&&(!/^https?:\/\/[^\s/]+(?:[/?#][^\s]*)?$/i.test(url)||url.length>2048))return this.toast('请输入有效的商品链接');
      if(this.updateGarment({purchaseUrl:url}))this.setData({catPersonalUrl:url});
    }});
  }
};
