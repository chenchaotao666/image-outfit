const api=require('../../../../shared/account-api');
const store=require('../../utils/closet-store');
const {dailyLayers}=require('./daily-model');
const {catalog}=require('./studio-model');
const {wardrobeCombinations,pairFamilies}=require('../../../../shared/wardrobe-combinations');
const media=(id,size)=>api.BASE+'/outfit-images/'+id+'/'+size;

module.exports={
  referenceTabChange(e){
    const active=e.currentTarget.dataset.tab==='references';
    this.setData({referenceActive:active});
    if(active)this.loadReferences();
  },
  async loadReferences(){
    if(this.referenceLoading)return;
    this.referenceLoading=true;
    this.setData({referenceRefreshing:true,referenceError:''});
    try{
      const items=catalog(store.read()).filter(item=>pairFamilies.includes(item.family));
      const input=items.map(({id,family,subcategory,color})=>({id:String(id),family,subcategory,color}));
      const recent=(this.data.referenceCards||[]).map(c=>c.key);
      const byId=new Map(items.map(({id,name,image})=>[String(id),{id,name,image}]));
      const display=cards=>{
        this.referenceBatch=cards.map(c=>({...c,items:c.ids.map(id=>byId.get(id)),cover:c.photos.length ? media(c.photos[0],'thumb') : ''}));
        this.referenceOffset=0;
        this.setData({referenceCards:this.referenceBatch.slice(0,8),referenceScroll:0});
      };
      const local=wardrobeCombinations(input,recent);
      if(!this.referenceBatch?.length)display(local);
      const {cards}=await api.call('/outfit-recommendations','POST',{
        items:input,recent
      });
      const families=new Map(input.map(item=>[item.id,item.family]));
      const pairs=cards.filter(card=>card.ids.length===2 && pairFamilies.every(f=>card.ids.some(id=>families.get(id)===f)));
      if(this.data.screen!=='referenceLook')display(pairs.length ? pairs : local);
    }catch(err){this.setData({referenceError:err.message||'加载失败，请重试'});}
    finally{this.referenceLoading=false;this.setData({referenceRefreshing:false});}
  },
  moreReferences(){
    if(!this.referenceBatch)return;
    const n=(this.data.referenceCards||[]).length;
    if(n<this.referenceBatch.length)this.setData({referenceCards:this.referenceBatch.slice(0,n+8)});
  },
  referenceScrolled(e){this.referenceOffset=e.detail.scrollTop;},
  openReference(e){
    this.setData({referenceScroll:this.referenceOffset||0});
    this.setReferenceIndex(Number(e.currentTarget.dataset.index));
    this.go('referenceLook','搭配详情');
  },
  setReferenceIndex(index){
    const card=this.referenceBatch?.[index];if(!card)return;
    const saved=store.read().looks.some(l=>l.referenceKey===card.key);
    this.setData({referenceIndex:index,referenceDetail:card,referenceSaved:saved,referenceTotal:this.referenceBatch.length,
      referencePhotos:card.photos.map(id=>({id,thumb:media(id,'thumb'),photo:media(id,'photo')}))});
  },
  moveReference(e){this.setReferenceIndex(this.data.referenceIndex+Number(e.currentTarget.dataset.step));},
  previewReference(e){wx.previewImage({current:e.currentTarget.dataset.url,urls:this.data.referencePhotos.map(p=>p.photo)});},
  saveReference(){
    const card=this.data.referenceDetail;
    if(store.read().looks.some(l=>l.referenceKey===card.key))return this.toast('已保存这套搭配');
    const pieces=card.ids.map(id=>this.data.studioItems.find(i=>String(i.id)===id));
    if(pieces.some(i=>!i))return this.toast('衣橱已变更，请刷新推荐');
    try{
      store.saveLook({name:card.title,referenceKey:card.key,layers:dailyLayers(pieces),background:'#ffffff',editor:'bangda'});
      this.refresh();this.setData({referenceSaved:true});this.toast('已保存到我的搭配');
    }catch(err){this.toast(err.message);}
  }
};
