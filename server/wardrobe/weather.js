// District names and station coordinates: QWeather LocationList, China-City-List v202506200.
const cities = require('./cities.json');
const {ApiError} = require('../contract');
const {createHash} = require('node:crypto');
const places = cities.map(([name,province,city,lat,lon])=>({
  id:createHash('sha256').update([name,province,city,lat,lon].join('/')).digest('hex').slice(0,12),name,province,city,lat,lon
}));
const cache = new Map();
let dispatcher;
function forecastRequest(url,options){
  if(process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy){
    dispatcher ??= new (require('undici').EnvHttpProxyAgent)();
  }
  return fetch(url,{...options,dispatcher,redirect:'error'});
}
function citySearch(params) {
  const q=(params.get('q') || '').trim().slice(0,48), province=params.get('province');
  if(!q && !province)return {provinces:[...new Set(places.map(p=>p.province))]};
  const rows=places.filter(p=>(!province || p.province===province) && (!q || (p.province+p.city+p.name).includes(q)));
  if(q) rows.sort((a,b)=>Number(b.name===q)-Number(a.name===q) || Number(b.name.startsWith(q))-Number(a.name.startsWith(q)));
  return {places:rows.slice(0,q?70:500)};
}
function nearest(lat,lon) {
  if (!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180) throw new ApiError('INVALID_DATA','无法读取定位');
  const factor=Math.cos(lat*Math.PI/180);
  const dist=p=>(p.lat-lat)**2+((p.lon-lon)*factor)**2;
  const p=places.reduce((best,row)=>dist(row)<dist(best)?row:best);
  if(dist(p)>1)throw new ApiError('NO_CITY','当前位置不在城市列表内，请手动选择');
  return p;
}
function condition(code){
  if(code===0)return '晴';if(code<4)return '多云';if(code<50)return '雾';if(code<58)return '小雨';
  if(code<70)return '雨';if(code<80)return '雪';if(code<83)return '阵雨';if(code<90)return '阵雪';return '雷雨';
}
async function weather(params, fetcher=forecastRequest) {
  const id=params.get('id'), name=params.get('city') || '东莞';
  const place=id?places.find(p=>p.id===id):places.find(p=>p.name===name || p.name+'市'===name);
  if(!place)throw new ApiError('NO_CITY','请重新选择常驻城市');
  const saved=cache.get(place.id);
  if(saved && Date.now()-saved.at < 1800000)return saved.value;
  const url=new URL('https://api.open-meteo.com/v1/forecast');
  url.search=new URLSearchParams({latitude:place.lat,longitude:place.lon,current:'temperature_2m,weather_code',daily:'temperature_2m_max,temperature_2m_min',forecast_days:'1',timezone:'Asia/Shanghai'});
  try{
    const res=await fetcher(url,{signal:AbortSignal.timeout(5500)});
    if(!res.ok)throw Error();
    const {current,daily}=await res.json();
    const vals=[current.temperature_2m,current.weather_code,daily.temperature_2m_min[0],daily.temperature_2m_max[0]];
    if(!vals.every(Number.isFinite))throw Error();
    const value={city:place.name,temp:Math.round(vals[0]),condition:condition(vals[1]),min:Math.round(vals[2]),max:Math.round(vals[3]),time:current.time};
    cache.set(place.id,{at:Date.now(),value});return value;
  }catch{throw new ApiError('WEATHER_UNAVAILABLE','天气暂未更新',503);}
}
module.exports={citySearch,nearest,weather};
