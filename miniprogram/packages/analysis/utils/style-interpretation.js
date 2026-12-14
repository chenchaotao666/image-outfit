// Consumer copy. These are explanations and try-on suggestions, not measured thresholds.
// Rationale: config/llm-prompt/判断依据-文献与理论.json (proportion, texture, body fit).
const volumeGuide=require('./volume-guide-data');
const curvatureGuide=require('./curvature-guide-data');
const dynamicsGuide=require('./dynamics-guide-data');
const guides={volume:volumeGuide,curvature:curvatureGuide,dynamics:dynamicsGuide};
function interpret(guide,selected,gender){
 const level=Number.isInteger(selected)?guide.levels[selected]:null;
 const {display}=guide;
 if(!level)return {selected:null,label:display.pending,explanation:guide.reason,suggestion:guide.recommendation};
 const copy=gender==='男'?level.male:gender==='女'?level.female:level;
 // Keep the highlighted label separate so editors can move it within the sentence.
 function format(template,key){
  const [before,after]=template.split('{'+key+'}');
  const fill=text=>text.replace(/\{(meaning|recommendation)\}/g,(_,field)=>copy[field]);
  return {before:fill(before),highlight:level[key],after:fill(after)};
 }
 const analysisCopy=format(display.analysis,'label');
 const clothingCopy=format(display.clothingByLabel?.[level.garmentLabel]||display.clothing,'garmentLabel');
 return {
  label:level.label,meaning:copy.meaning,analysisCopy,clothingCopy,fitNote:display.fitNote,
  explanation:analysisCopy.before+analysisCopy.highlight+analysisCopy.after,
  suggestion:copy.recommendation
 };
}
module.exports={guides,interpret};
