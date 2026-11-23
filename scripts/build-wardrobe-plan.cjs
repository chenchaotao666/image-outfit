const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const config=JSON.parse(fs.readFileSync(path.join(root,'config/llm-prompt/衣橱规划/衣橱分析/衣橱规划-推荐规则.json'),'utf8'));
const refs=JSON.parse(fs.readFileSync(path.join(root,'config/llm-prompt/判断依据-文献与理论.json'),'utf8'));
const women=JSON.parse(fs.readFileSync(path.join(root,'config/llm-prompt/衣橱规划/衣橱分析/女性衣橱规划-推荐规则.json'),'utf8'));
const womenItems=JSON.parse(fs.readFileSync(path.join(root,'config/llm-prompt/衣橱规划/衣橱单品/女性衣橱单品-展示规则.json'),'utf8'));
function validatePlan(config){
 for(const id of config.sourceIds)if(!refs.sources.some(s=>s.id===id))throw Error('未知文献 '+id);
 const ids=new Set();
 for(const group of ['color','style','quantity']){
  for(const rule of [...config[group+'Rules'],config[group+'Default']]){
   if(ids.has(rule.id)||!rule.reason)throw Error('规则无效 '+rule.id);
   ids.add(rule.id);
   if(rule.when&&Object.keys(rule.when).some(k=>k!=='styleIndex'))throw Error('未知输入');
   if(group==='quantity'){
    if(rule.counts.length!==config.categories.length||!rule.counts.every(n=>Number.isInteger(n)&&n>=0)||!rule.counts.some(n=>n>0))throw Error('数量无效');
   }else if(!Number.isInteger(rule.percent)||rule.percent<0||rule.percent>100)throw Error('比例无效');
  }
 }
}
validatePlan(config);validatePlan(women);
const itemRules=JSON.parse(fs.readFileSync(path.join(root,'config/llm-prompt/衣橱规划/衣橱单品/衣橱单品-展示规则.json'),'utf8'));
const itemLibrary=JSON.parse(fs.readFileSync(path.join(root,'config/llm-prompt/衣橱规划/衣橱单品/衣橱单品-图片库.json'),'utf8'));
for(const [rules,plan] of [[itemRules,config],[womenItems,women]]){
 for(const group of rules.groups)if(!plan.categories.some(c=>c.name===group.category))throw Error('未知衣橱分类 '+group.id);
}
const imageIds=new Set();for(const x of [itemLibrary.cover,itemLibrary.womenCover,...itemLibrary.images]){
 if(!x.source||!x.rights||!x.src.startsWith('/packages/wardrobe-guide/assets/')||x.src.includes('..')||!fs.existsSync(path.join(root,'miniprogram',x.src)))throw Error('单品素材无效 '+x.src);
 if(x.id){if(imageIds.has(x.id)||!(x.gender==='女'?womenItems:itemRules).groups.some(g=>g.id===x.group)||!x.advice||!x.name||!Number.isInteger(x.order))throw Error('单品配置无效 '+x.id);imageIds.add(x.id);}
}
const out='// Generated from config/llm-prompt/衣橱规划.\nmodule.exports='+JSON.stringify({...config,women,womenItems,itemRules,itemLibrary,sources:refs.sources.filter(s=>config.sourceIds.includes(s.id))},null,2)+';\n';
const target=path.join(root,'miniprogram/shared/guides/wardrobe-plan-data.js');
if(process.argv.includes('--check')){if(!fs.existsSync(target)||fs.readFileSync(target,'utf8')!==out)throw Error('请运行 npm run build:wardrobe-plan');}else fs.writeFileSync(target,out);
console.log('Wardrobe rules validated.');
