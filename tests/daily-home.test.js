const test=require('node:test');
const assert=require('node:assert/strict');
const {dailyView,library,prefsForEdit}=require('../miniprogram/packages/wardrobe/pages/manager/daily-model');
const {openDatabase}=require('../server/database');
const geo=require('../server/wardrobe/weather');

test('daily home prioritizes the calendar and retains an explicitly swapped outfit',()=>{
  const date='2026-11-29', now=new Date(2026,10,29,10);
  const items=[{id:'a',name:'T恤',category:'内搭'},{id:'b',name:'衬衫',category:'内搭'},{id:'p',name:'长裤',category:'下装'}];
  const look={id:'l',name:'通勤',layers:[{itemId:'a'},{itemId:'p'}]};
  const state={items,profile:{},looks:[look],calendar:[{date,lookId:'l'}]};
  assert.equal(dailyView(state,now).name,'通勤');
  state.dailyOutfits={[date]:{itemIds:['b','p'],ignorePlan:true,wornSignatures:['a|p']}};
  const next=dailyView(state,now);
  assert.equal(next.signature,'b|p');assert.equal(next.worn,false);assert.equal(next.planned,false);
  assert.equal(dailyView({...state,items:[]},now).items.length,0);
});

test('inspiration counts a saved fitting once and preserves custom preferences',()=>{
  const state={looks:[{id:'l',tryOnId:'r',layers:[],favorite:true}],calendar:[{date:'2026-11-29',lookId:'l'},{date:'2026-11-29',lookId:'l'}]};
  const rows=library(state,[{id:'r'},{id:'separate'}]);
  assert.equal(rows.length,2);assert.equal(rows[0].wears,1);
  assert.ok(prefsForEdit({styles:['极简都市']})[0].options.find(v=>v.name==='极简都市' && v.on));
});

test('check-in and referral rewards are granted exactly once per eligible account',()=>{
  const db=openDatabase(':memory:');
  try{
    const a=db.login('owner-a').userId,b=db.login('owner-b').userId;
    const host=db.rewards(a);
    assert.equal(db.rewardAction(a,{action:'check'}).balance,1);
    assert.equal(db.rewardAction(a,{action:'check'}).balance,1);
    assert.throws(()=>db.rewardAction(a,{action:'invite',code:host.code}));
    assert.equal(db.rewardAction(b,{action:'invite',code:host.code}).balance,1);
    assert.throws(()=>db.rewardAction(b,{action:'invite',code:host.code}));
    assert.equal(db.rewards(a).balance,2);
    assert.throws(()=>db.rewardAction(b,{action:'campaign',link:'bad'}));
    assert.equal(db.rewardAction(b,{action:'campaign',link:'https://example.com/post'}).campaignPending,true);
  }finally{db.close();}
});

test('city search, approximate lookup and forecast agree on the selected city',async()=>{
  assert.ok(geo.citySearch(new URLSearchParams()).provinces.includes('广东省'));
  const place=geo.citySearch(new URLSearchParams({q:'东莞'})).places[0];
  assert.equal(place.name,'东莞');assert.equal(geo.nearest(place.lat,place.lon).id,place.id);
  const forecast=await geo.weather(new URLSearchParams({id:place.id}),async url=>{
    assert.equal(url.searchParams.get('latitude'),String(place.lat));
    return {ok:true,json:async()=>({current:{temperature_2m:18.7,weather_code:0},daily:{temperature_2m_max:[23],temperature_2m_min:[15]}})};
  });
  assert.deepEqual([forecast.city,forecast.temp,forecast.condition,forecast.min,forecast.max],['东莞',19,'晴',15,23]);
});
