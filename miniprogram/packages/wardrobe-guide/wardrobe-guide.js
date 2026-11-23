const config=require('../../shared/guides/wardrobe-plan-data'),planning=require('../../shared/guides/wardrobe-plan');
function view(report){
 const plan=planning.view(report),gender=report.profile?.gender;
 const rules=gender==='女'?config.womenItems:config.itemRules;
 return {...rules,cover:(gender==='女'?config.itemLibrary.womenCover:config.itemLibrary.cover).src,summary:plan.wardrobePlan.quantityText,
 groups:rules.groups.map(g=>({...g,quantity:plan.wardrobe.find(x=>x.name===g.category)?.count,
 items:config.itemLibrary.images.filter(x=>x.enabled&&x.group===g.id&&(x.gender==='通用'||x.gender===gender)).sort((a,b)=>a.order-b.order||a.id.localeCompare(b.id))}))};
}
module.exports={view};
