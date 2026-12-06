const api = require('../../../../shared/account-api');
const store = require('../../utils/closet-store');
const model = require('./daily-model');
const dataOf = event => event.currentTarget.dataset;
const updateDay = (state,date,patch) => {
  state.dailyOutfits = state.dailyOutfits || {};
  state.dailyOutfits[date] = {...state.dailyOutfits[date],...patch};
};
module.exports = {
  landingView(state,studio){
    const daily=model.dailyView(state), library=model.library(state,studio.fittingHistory);
    daily.items=daily.items.map(item=>studio.studioItems.find(piece=>piece.id===item.id) || item);
    const libraryFilter=this.data.libraryFilter || '全部';
    const tags=Object.values(state.profile.preferences || {}).flat();
    return {daily, preferenceLabel:tags.slice(0,3).join(' · '),
      countTiles:[{key:'closet',icon:'hanger',label:'我的衣橱',unit:'件',value:state.items.length},{key:'library',icon:'dress',label:'我的搭配',unit:'套',value:library.length},
        {key:'favorites',icon:'heart',label:'我的收藏',unit:'个',value:library.filter(l=>l.favorite).length}],
      library, displayedLibrary:library.filter(l=>libraryFilter==='全部' || (libraryFilter==='收藏'?l.favorite:libraryFilter==='AI 生成'?l.ai:!l.ai)),
      favoritesTotal:library.filter(l=>l.favorite).length, preferenceTags:Object.values(state.profile.preferences || {}).flat(),
      darkMode:!!state.settings.night};
  },
  openRoot(e){return this.switchTab({detail:{tab:dataOf(e).tab}});},
  dailySheet(){if(this.data.daily.items.length)this.setData({landingSheet:'today'});else this.switchTab({detail:{tab:'closet'}});},
  closeLanding(){this.setData({landingSheet:'',customGroup:'',rewardError:''});},
  dailySwap(){
    const {state,daily}=this.data;
    if(!daily.items.length)return this.dailySheet();
    const next={...state,dailyOutfits:{...state.dailyOutfits}};
    for(let n=1;n<=Math.min(state.items.length+3,100);n++){
      updateDay(next,daily.date,{itemIds:[],lookId:'',round:daily.round+n,ignorePlan:true});
      const pick=model.dailyView(next);
      if(pick.signature!==daily.signature){
        this.persist(s=>updateDay(s,daily.date,{round:pick.round,itemIds:pick.items.map(i=>i.id),lookId:'',ignorePlan:true}));return;
      }
    }
    this.toast('暂时只有这一套，可再添加几件衣物');
  },
  async generateDaily(){
    if(this.data.generatingDaily)return;
    const {daily,state,studioItems,weather}=this.data;
    const owner=api.cachedUser(), date=daily.date;
    this.setData({generatingDaily:true});
    try{
      const items=studioItems.slice(0,160).map(i=>({id:i.id,name:i.name,category:i.family,color:i.color,style:i.style,season:i.season,wearCount:i.wearCount}));
      const condition=weather?weather.city+' '+weather.condition+' '+weather.min+'–'+weather.max+'℃':'';
      const response=await api.call('/wardrobe/stylist','POST',{question:'从我的衣橱推荐一套今天穿的完整搭配，给出简短理由。'+condition,items,
        outfit:daily.items.map(i=>i.name).join('、'),preference:[state.stylistMemory,...Object.values(state.profile.preferences || {}).flat()].filter(Boolean).join('、')},owner);
      if(this.unloaded || this.data.daily.date!==date || this.data.daily.signature!==daily.signature || this.data.landingSheet!=='today' || (owner && owner!==api.cachedUser()))return;
      const ids=response.itemIds.filter(id=>this.data.state.items.some(i=>i.id===id));
      if(!ids.length)return this.toast('衣橱中暂无可用的推荐组合');
      this.persist(s=>updateDay(s,date,{itemIds:ids,lookId:'',ignorePlan:true,aiSignature:ids.join('|'),explanation:response.reply}));
    }catch(error){if(!this.unloaded)this.toast(error.message || '推荐暂时不可用');}
    finally{if(!this.unloaded)this.setData({generatingDaily:false});}
  },
  swapDailyItem(e){
    const id=dataOf(e).id, daily=this.data.daily;
    const original=this.data.studioItems.find(i=>i.id===id);
    if(!original)return;
    const used=new Set(daily.items.map(i=>i.id));
    const choices=this.data.studioItems.filter(i=>i.family===original.family && !used.has(i.id));
    if(!choices.length)return this.toast('衣橱里暂时没有同类替换单品');
    this.setData({replacementId:id,replacements:choices,landingSheet:'replace'});
  },
  selectReplacement(e){
    const {daily,replacementId}=this.data;
    if(this.persist(s=>updateDay(s,daily.date,{itemIds:daily.items.map(i=>i.id===replacementId?dataOf(e).id:i.id),lookId:'',ignorePlan:true})))this.setData({landingSheet:'today'});
  },
  dailyItem(e){this.closeLanding();this.studioItem(e);},
  saveDaily(mark=false){
    const {daily}=this.data;
    if(!daily.items.length)return;
    const key=daily.date+'_'+daily.signature;
    try{
      let look=store.read().looks.find(l=>l.id===daily.lookId || l.dailyKey===key);
      if(!look)look=store.saveLook({name:'今日穿搭 · '+daily.date.slice(5),dailyDate:daily.date,dailyKey:key,editor:'bangda',
        layers:daily.layers,background:'#f6edde',occasion:'日常'});
      if(mark && !daily.worn)store.schedule(daily.date,look.id);
      if(this.persist(s=>updateDay(s,daily.date,{lookId:look.id,itemIds:daily.items.map(i=>i.id),...(mark?{wornSignatures:[...new Set([...(s.dailyOutfits?.[daily.date]?.wornSignatures || [s.dailyOutfits?.[daily.date]?.wornSignature]).filter(Boolean),daily.signature])]}:{})}))){
        this.toast(mark?'已记录今天的穿搭':'已保存到搭配灵感');
      }
    }catch(error){this.toast(error.message);}
  },
  bookmarkDaily(){this.saveDaily(false);},
  wearDaily(){if(this.data.daily.worn)return this.toast('今天已记录这套穿搭');this.saveDaily(true);},
  tryDaily(){this.closeLanding();this.openCommunity({action:'editor',itemIds:this.data.daily.items.map(i=>i.id),studio:true,fitting:true});},
  voteDaily(e){
    const {daily}=this.data, vote=dataOf(e).value;
    this.persist(s=>{const votes={...s.dailyOutfits?.[daily.date]?.votes};votes[daily.signature]=daily.vote===vote?'':vote;updateDay(s,daily.date,{votes});});
  },
  homeAsk(e){
    const question=(dataOf(e).question || this.data.homeQuestion || '').trim();
    this.closeLanding();this.openStylist();
    if(question){this.newChat();this.setData({chatInput:question,homeQuestion:''});this.askStylist({currentTarget:{dataset:{question,outfit:this.data.daily.items.map(i=>i.name).join('、')}}});}
  },
  async loadForecast(){
    const settings=this.data.state?.settings;
    if(!settings || this.data.tab!=='home')return;
    const city=settings.place?.id || settings.city || '东莞';
    if(this.forecastCity===city && Date.now()-this.forecastAt<1800000)return;
    this.forecastCity=city;this.forecastAt=Date.now();
    this.setData({weather:null,weatherPending:true});
    try{
      const result=await api.call('/wardrobe/weather?'+(settings.place?'id=':'city=')+encodeURIComponent(city));
      if(!this.unloaded && this.forecastCity===city)this.setData({weather:result,weatherPending:false});
    }catch{if(!this.unloaded && this.forecastCity===city){this.forecastAt=Date.now()-1740000;this.setData({weatherPending:false});}}
  },
  async cityDirectory(){
    this.go('homeCity','常驻城市');this.setData({cityQuery:'',province:'',cityResults:[],cityStatus:''});
    await this.requestCities();
  },
  async requestCities(){
    const {cityQuery='',province=''}=this.data;
    const request={};this.cityRequest=request;
    this.setData({cityStatus:'正在读取…'});
    try{
      const result=await api.call('/wardrobe/places?q='+encodeURIComponent(cityQuery)+'&province='+encodeURIComponent(province));
      if(this.cityRequest!==request || this.unloaded)return;
      this.setData({...(result.provinces?{provinces:result.provinces}:{}),cityResults:result.places || [],cityStatus:''});
    }catch(error){if(this.cityRequest===request && !this.unloaded)this.setData({cityStatus:error.message,cityResults:[]});}
  },
  searchCity(e){
    this.setData({cityQuery:e.detail.value,province:'',cityResults:[]});this.cityRequest=null;
    clearTimeout(this.citySearchTimer);this.citySearchTimer=setTimeout(()=>this.requestCities(),200);
  },
  browseProvince(e){this.setData({province:dataOf(e).name || '',cityQuery:'',cityResults:[]});this.requestCities();},
  pickPlace(e){const id=dataOf(e).id, place=[...this.data.cityResults,...(this.data.state.settings.recentPlaces || [])].find(p=>p.id===id);if(place)this.applyPlace(place,false);},
  applyPlace(place,automatic){
    const {id,name,province,city}=place;
    const selected={id,name,province,city};
    if(this.persist(s=>{
      s.settings.place=selected;s.settings.city=name;s.settings.autoCity=automatic;
      s.settings.recentPlaces=[selected,...(s.settings.recentPlaces || []).filter(p=>p.id!==id)].slice(0,5);
    })){this.back();this.loadForecast();}
  },
  async locateCity(){
    if(this.locating)return;
    this.locating=true;
    try{
      const point=await new Promise((resolve,reject)=>wx.getFuzzyLocation({type:'wgs84',success:resolve,fail:reject}));
      const place=await api.call('/wardrobe/places/nearest?lat='+Number(point.latitude).toFixed(2)+'&lon='+Number(point.longitude).toFixed(2));
      if(!this.unloaded && this.data.screen==='homeCity')this.applyPlace(place,true);
    }catch{this.toast('未取得定位，可搜索或按省份选择');}
    finally{this.locating=false;}
  }
};
